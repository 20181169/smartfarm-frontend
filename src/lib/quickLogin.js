// Only the role and account ID are saved here. The browser manages passwords.
const key = 'dongyang_quick_login'
const roles = {
  PLANT_OPERATOR: '발전소 담당자',
  INSPECTOR: '현장점검자',
  ADMINISTRATIVE_ADMIN: '행정관리자',
  CENTRAL_ADMIN: '중앙관리자',
  VIEWER: '조회자',
  SYS_ADMIN: '시스템 관리자',
}

export function supportsQuickLogin() {
  return window.isSecureContext && typeof window.PasswordCredential === 'function' &&
    !!navigator.credentials?.get && !!navigator.credentials?.store
}

export function savedAccounts() {
  if (!supportsQuickLogin()) return []
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    return Object.entries(roles)
      .filter(([roleCode]) => typeof saved?.[roleCode] === 'string' && saved[roleCode])
      .map(([roleCode, label]) => ({ roleCode, label, userId: saved[roleCode] }))
  } catch {
    return []
  }
}

function updateAccounts(accounts) {
  localStorage.setItem(key, JSON.stringify(Object.fromEntries(accounts.map(a => [a.roleCode, a.userId]))))
}

export async function saveAccount(user, email, password) {
  if (!Object.hasOwn(roles, user.roleCode)) return
  const credential = new PasswordCredential({ id: email, password, name: roles[user.roleCode] })
  await navigator.credentials.store(credential)
  rememberAccount(user)
}

export function rememberAccount(user) {
  if (!Object.hasOwn(roles, user.roleCode)) return
  const accounts = savedAccounts().filter(a => a.roleCode !== user.roleCode && a.userId !== user.userId)
  updateAccounts([...accounts, user])
}

export function forgetAccount(roleCode) {
  updateAccounts(savedAccounts().filter(a => a.roleCode !== roleCode))
}

export async function getCredential() {
  const credential = await navigator.credentials.get({ password: true, mediation: 'optional' })
  if (credential?.type !== 'password' || !credential.id || !credential.password) return null
  return credential
}
