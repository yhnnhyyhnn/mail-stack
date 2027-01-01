// 用户名策略校验错误 → i18n key 映射（批量注册页 / 设置页共用）
import type { UsernameErrorCode } from '@shared/username'

const ERROR_KEYS: Record<UsernameErrorCode, string> = {
  emptyPrefix: 'batch.errEmptyPrefix',
  invalidChar: 'batch.errInvalidChar',
  emptyTemplate: 'batch.errEmptyTemplate',
  invalidTemplate: 'batch.errInvalidTemplate',
  unknownVariable: 'batch.errUnknownVariable',
  invalidVariableArg: 'batch.errInvalidVariableArg',
  needsDynamicVariable: 'batch.errNeedsDynamicVariable',
  tooLong: 'batch.errTooLong'
}

export function usernameErrorKey(code: UsernameErrorCode): string {
  return ERROR_KEYS[code] ?? 'batch.errInvalidTemplate'
}
