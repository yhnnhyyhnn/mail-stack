import { app, BrowserWindow, Menu, shell } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { initDb, closeDb } from './db'
import { registerIpc } from './ipc'
import { startPoller, stopPoller } from './poller'
import { createTray } from './tray'
import { applyWindowLocale } from './windowTitle'

let mainWindow: BrowserWindow | null = null
let quitting = false

/**
 * 免安装（portable 单文件 exe）运行时：把数据目录固定在 MailStack.exe 同级目录的
 * MailStackData 下，双击 exe 即在当前目录创建数据目录并初始化数据库。
 * 安装版 / win-unpacked 不设置该环境变量，仍沿用系统默认的 userData 位置。
 */
function initPortableDataDir(): void {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR
  if (!portableDir) return
  const dataDir = join(portableDir, 'MailStackData')
  try {
    mkdirSync(dataDir, { recursive: true })
    app.setPath('userData', dataDir)
  } catch (err) {
    // exe 所在目录不可写（如只读介质），退回系统默认 userData，保证仍能启动
    console.error('[mail-stack] 无法在 exe 同级目录创建数据目录，改用系统默认位置:', err)
  }
}

initPortableDataDir()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'MailStack 临时邮箱客户端',
    backgroundColor: '#f5f7fa',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    },
    show: false
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.on('close', (e) => {
    // 关闭到托盘，退出走托盘菜单
    if (!quitting) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function showMainWindow(): void {
  if (!mainWindow) {
    createWindow()
    return
  }
  mainWindow.show()
  mainWindow.focus()
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', showMainWindow)

  app.whenReady().then(() => {
    initDb()
    registerIpc()

    // 去掉顶部原生菜单栏
    Menu.setApplicationMenu(null)

    if (process.env.MAILSTACK_SMOKE && !app.isPackaged) {
      void runSmokeTests()
      return
    }

    createWindow()
    createTray()
    startPoller()

    // 窗口标题跟随已保存的语言偏好
    import('./db/repo')
      .then(({ getSettings }) => applyWindowLocale(getSettings().locale))
      .catch(() => {})

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

/**
 * 冒烟测试：MAILSTACK_SMOKE=1 启动时依次实测各站点适配器，
 * 结果以 JSON 打印到 stdout 后退出。
 */
async function runSmokeTests(): Promise<void> {
  const { getProvider, listProviderMetas } = await import('./providers/registry')

  // 单站点调试模式：MAILSTACK_SMOKE=debug:<providerId>
  const debugProvider = process.env.MAILSTACK_SMOKE!.startsWith('debug:')
    ? process.env.MAILSTACK_SMOKE!.slice('debug:'.length)
    : ''
  if (debugProvider) {
    const { pFetch, pJson } = await import('./providers/http')
    const url =
      debugProvider === 'guerrilla'
        ? 'https://api.guerrillamail.com/ajax.php?f=get_email_address&lang=en'
        : 'https://example.com/'
    const out: Record<string, unknown> = {}
    // 模拟 pJson 在 GET 上附加 Content-Type 的行为
    try {
      const res = await pFetch(debugProvider, url, {
        timeoutMs: 20000,
        headers: { 'Content-Type': 'application/json' }
      })
      const text = await res.text()
      out['getWithContentType'] = { status: res.status, len: text.length, head: text.slice(0, 200) }
    } catch (e) {
      out['getWithContentType'] = { error: e instanceof Error ? e.message : String(e) }
    }
    try {
      const r = await pJson<unknown>(debugProvider, url, 'GET')
      out['pJson'] = r
    } catch (e) {
      out['pJson'] = { error: e instanceof Error ? e.message : String(e) }
    }
    process.stdout.write(`@@SMOKE@@${JSON.stringify(out, null, 2)}@@END@@\n`)
    quitting = true
    setTimeout(() => app.exit(0), 200)
    return
  }

  // 端到端模式：MAILSTACK_SMOKE=e2e 真实注册→轮询入库→DB读取→OTP提取
  if (process.env.MAILSTACK_SMOKE === 'e2e') {
    const { getProvider } = await import('./providers/registry')
    const { extractOtp } = await import('./otp')
    const {
      insertAccount,
      listAccounts,
      listMails,
      updateAccount,
      deleteAccount,
      exportAccounts,
      importAccounts
    } = await import('./db/repo')
    const { checkAccount } = await import('./poller')
    const out: Record<string, unknown> = {}
    try {
      // 1. 创建 guerrilla 账号（有保证的欢迎邮件）并入库
      const p = getProvider('guerrilla')
      const created = await p.createAddress({ domain: '' })
      const acc = insertAccount('guerrilla', created.address, created.credential, 'e2e测试')
      out.created = created.address
      // 2. 走完整轮询检查管线（provider→mapMail→insertMailIfNew→未读计数）
      const fresh = await checkAccount(acc)
      out.pollerNewMails = fresh.length
      // 3. 从 DB 读取
      const inDb = listMails(acc.id, {})
      out.dbMails = inDb.rows.map((m) => ({
        from: m.fromAddr,
        subject: m.subject,
        otp: m.otpCode,
        preview: m.preview.slice(0, 60)
      }))
      // 4. 二次轮询不重复入库
      const fresh2 = await checkAccount(acc)
      out.secondPollNewMails = fresh2.length
      // 5. 更新/导出/导入/删除 CRUD
      await updateAccount(acc.id, { label: 'e2e改名' })
      const exported = JSON.stringify(exportAccounts())
      const imp = importAccounts(JSON.parse(exported))
      out.importSkipped = imp.skipped // 同地址应跳过
      out.accountCount = listAccounts().length
      await deleteAccount(acc.id)
      out.afterDelete = listAccounts().length
      // 6. OTP 提取样例
      out.otpSamples = [
        extractOtp('您的验证码是 483920，请勿泄露'),
        extractOtp('Your verification code: 65103. It expires in 10 minutes.'),
        extractOtp('点击激活: https://example.com/verify?token=abc123 或输入 998877'),
        extractOtp('订单已发货，单号 SF1234567890，预计明天送达')
      ]
    } catch (e) {
      out.error = e instanceof Error ? `${e.message}\n${e.stack?.split('\n').slice(0, 3).join('\n')}` : String(e)
    }
    process.stdout.write(`@@SMOKE@@${JSON.stringify(out, null, 2)}@@END@@\n`)
    quitting = true
    setTimeout(() => app.exit(0), 200)
    return
  }

  const results: Record<string, unknown> = {}
  for (const meta of listProviderMetas()) {
    const r: Record<string, unknown> = { provider: meta.id }
    const p = getProvider(meta.id)
    try {
      const domains = await p.listDomains()
      r.domains = domains.slice(0, 4).map((d) => d.domain + (d.isVip ? '(vip)' : ''))
      r.domainCount = domains.length
    } catch (e) {
      r.domainsError = e instanceof Error ? e.message : String(e)
    }
    try {
      const domain = meta.id === 'linshiyouxiang' ? '' : ((r.domains as string[])?.[0] ?? '')
      const created = await p.createAddress({ domain })
      r.created = created.address
      const mails = await p.listMails(created.credential, 10, 0)
      r.listMails = `ok(${mails.length})`
    } catch (e) {
      r.createError = e instanceof Error ? e.message : String(e)
    }
    results[meta.id] = r
  }
  process.stdout.write(`@@SMOKE@@${JSON.stringify(results, null, 2)}@@END@@\n`)
  quitting = true
  setTimeout(() => app.exit(0), 200)
}

app.on('before-quit', () => {
  quitting = true
  stopPoller()
})

app.on('window-all-closed', () => {
  // 常驻托盘，不退出
})

app.on('quit', () => {
  closeDb()
})

// 邮件内链接不走应用内窗口：http(s) 链接交给系统浏览器打开
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
})
