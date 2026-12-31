import { contextBridge, ipcRenderer } from 'electron'
import type { MailStackApi } from '@shared/api'

const api: MailStackApi = {
  providers: {
    list: () => ipcRenderer.invoke('providers:list'),
    domains: (providerId) => ipcRenderer.invoke('providers:domains', providerId)
  },
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    createBatch: (req) => ipcRenderer.invoke('accounts:createBatch', req),
    update: (id, patch) => ipcRenderer.invoke('accounts:update', id, patch),
    delete: (id, deleteRemote) => ipcRenderer.invoke('accounts:delete', id, deleteRemote),
    check: (id) => ipcRenderer.invoke('accounts:check', id),
    checkAll: () => ipcRenderer.invoke('accounts:checkAll'),
    export: () => ipcRenderer.invoke('accounts:export'),
    import: (json) => ipcRenderer.invoke('accounts:import', json)
  },
  mails: {
    list: (accountId, opts = {}) => ipcRenderer.invoke('mails:list', accountId, opts),
    detail: (accountId, mailId) => ipcRenderer.invoke('mails:detail', accountId, mailId),
    markRead: (mailId) => ipcRenderer.invoke('mails:markRead', mailId),
    markAllRead: (accountId) => ipcRenderer.invoke('mails:markAllRead', accountId),
    delete: (accountId, mailId, deleteRemote) =>
      ipcRenderer.invoke('mails:delete', accountId, mailId, deleteRemote)
  },
  send: {
    mail: (req) => ipcRenderer.invoke('send:mail', req)
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    set: (patch) => ipcRenderer.invoke('settings:set', patch)
  },
  poll: {
    trigger: () => ipcRenderer.invoke('poll:trigger'),
    restart: () => ipcRenderer.invoke('poll:restart')
  },
  proxy: {
    test: (providerId) => ipcRenderer.invoke('proxy:test', providerId)
  },
  app: {
    openUserData: () => ipcRenderer.invoke('app:openUserData')
  },
  on: {
    mailNew: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload)
      ipcRenderer.on('mail:new', handler)
      return () => ipcRenderer.removeListener('mail:new', handler)
    },
    pollDone: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload)
      ipcRenderer.on('poll:done', handler)
      return () => ipcRenderer.removeListener('poll:done', handler)
    },
    unreadChanged: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload)
      ipcRenderer.on('unread:changed', handler)
      return () => ipcRenderer.removeListener('unread:changed', handler)
    },
    notificationClicked: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, payload: unknown) => cb(payload)
      ipcRenderer.on('notification:clicked', handler)
      return () => ipcRenderer.removeListener('notification:clicked', handler)
    }
  }
}

contextBridge.exposeInMainWorld('mailstack', api)
