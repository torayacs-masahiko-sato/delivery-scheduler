const BASE = '';
// ログイン済みトークンを全リクエストに付与する（サーバー側で /api は ログイン必須のため）
function authHeader() {
  try {
    const u = JSON.parse(sessionStorage.getItem('ds_user'));
    return u?.token ? { Authorization: `Bearer ${u.token}` } : {};
  } catch { return {}; }
}
async function req(method, path, body) {
  const res = await fetch(`${BASE}/api${path}`, {
    method, headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'エラーが発生しました' }));
    // ログイン有効期限切れ（12時間経過・サーバー再起動後の鍵変更など）→ ログイン画面へ戻す
    if (res.status === 401 && err.auth) {
      sessionStorage.removeItem('ds_user');
      window.location.reload();
    }
    throw new Error(err.error || 'エラーが発生しました');
  }
  return res.json();
}
export const api = {
  login: (loginId, password) => req('POST', '/auth/login', { name: loginId, password }),
  // 多要素認証
  mfaVerify: (mfa_token, code) => req('POST', '/auth/mfa/verify', { mfa_token, code }),
  mfaSetupStart: (setup_token) => req('POST', '/auth/mfa/setup-start', { setup_token }),
  mfaSetupConfirm: (setup_token, code) => req('POST', '/auth/mfa/setup-confirm', { setup_token, code }),
  mfaStatus: () => req('GET', '/mfa/status'),
  mfaDisable: (password, code) => req('POST', '/mfa/disable', { password, code }),
  mfaNewBackupCodes: (code) => req('POST', '/mfa/backup-codes', { code }),
  mfaReset: (userId) => req('POST', `/users/${userId}/mfa-reset`),
  // パスキー（生体認証・端末PIN）
  passkeyLoginOptions: () => req('POST', '/auth/passkey/options'),
  passkeyLoginVerify: (response, challenge_token) => req('POST', '/auth/passkey/verify', { response, challenge_token }),
  passkeyRegisterOptions: () => req('POST', '/passkey/register-options'),
  passkeyRegisterVerify: (response, challenge_token, device_name) => req('POST', '/passkey/register-verify', { response, challenge_token, device_name }),
  passkeyList: () => req('GET', '/passkey/list'),
  passkeyDelete: (id) => req('DELETE', `/passkey/${encodeURIComponent(id)}`),
  userPasskeys: (userId) => req('GET', `/users/${userId}/passkeys`),
  deleteUserPasskey: (userId, id) => req('DELETE', `/users/${userId}/passkeys/${encodeURIComponent(id)}`),
  getUsers: () => req('GET', '/users'),
  createUser: (data) => req('POST', '/users', data),
  updateUser: (id, data) => req('PUT', `/users/${id}`, data),
  deleteUser: (id) => req('DELETE', `/users/${id}`),
  getAdmins: () => req('GET', '/admins'),
  createAdmin: (data) => req('POST', '/admins', data),
  updateAdmin: (id, data) => req('PUT', `/admins/${id}`, data),
  deleteAdmin: (id) => req('DELETE', `/admins/${id}`),
  getCsMembers: () => req('GET', '/cs-members'),
  createCsMember: (data) => req('POST', '/cs-members', data),
  updateCsMember: (id, data) => req('PUT', `/cs-members/${id}`, data),
  deleteCsMember: (id) => req('DELETE', `/cs-members/${id}`),
  getConflicts: (date, time, exclude_project_id, area) => {
    const p = new URLSearchParams({ date });
    if (time) p.set('time', time);
    if (exclude_project_id) p.set('exclude_project_id', exclude_project_id);
    if (area) p.set('area', area);
    return req('GET', `/schedule/conflicts?${p}`);
  },
  getBlockedDates: (area) => req('GET', `/blocked-dates${area ? `?area=${encodeURIComponent(area)}` : ''}`),
  createBlockedDate: (data) => req('POST', '/blocked-dates', data),
  deleteBlockedDate: (id) => req('DELETE', `/blocked-dates/${id}`),
  // 担当表：案件以外の予定（年休・外出など）。from/to は 'YYYY-MM-DD'
  getMemberSchedules: (from, to) => req('GET', `/member-schedules?from=${from}&to=${to}`),
  createMemberSchedule: (data) => req('POST', '/member-schedules', data),
  updateMemberSchedule: (id, data) => req('PUT', `/member-schedules/${id}`, data),
  deleteMemberSchedule: (id) => req('DELETE', `/member-schedules/${id}`),
  // CS部員が受注した案件を担当表から登録（候補日または確定日つき）
  createCsProject: (data) => req('POST', '/cs-projects', data),
  getEmailSettings: () => req('GET', '/settings/email'),
  updateEmailSettings: (data) => req('PUT', '/settings/email', data),
  testEmail: () => req('POST', '/settings/email/test'),
  getEmailTemplates: () => req('GET', '/settings/email-templates'),
  updateEmailTemplates: (data) => req('PUT', '/settings/email-templates', data),
  resetEmailTemplates: () => req('POST', '/settings/email-templates/reset'),
  getProjects: () => req('GET', '/projects'),
  getProject: (id) => req('GET', `/projects/${id}`),
  createProject: (data) => req('POST', '/projects', data),
  updateProject: (id, data) => req('PUT', `/projects/${id}`, data),
  addCandidate: (projectId, data) => req('POST', `/projects/${projectId}/candidates`, data),
  updateCandidate: (projectId, candidateId, data) => req('PUT', `/projects/${projectId}/candidates/${candidateId}`, data),
  deleteCandidate: (projectId, candidateId) => req('DELETE', `/projects/${projectId}/candidates/${candidateId}`),
  finalizeCandidates: (projectId) => req('POST', `/projects/${projectId}/candidates/finalize`),
  confirmSchedule: (id, data) => req('POST', `/projects/${id}/confirm-schedule`, data),
  updateConfirmedCsMembers: (id, cs_members) => req('PUT', `/projects/${id}/cs-members`, { cs_members }),
  // 確定済み案件の日程変更（リスケ・管理者）。{ date, time, cs_members, reason, notify }
  reschedule: (id, data) => req('POST', `/projects/${id}/reschedule`, data),
  restoreProject: (id, data) => req('POST', `/projects/${id}/restore`, data),
  extendAutoCancel: (id, data) => req('POST', `/projects/${id}/extend-auto-cancel`, data),
  cancelProject: (id, data) => req('POST', `/projects/${id}/cancel`, data),
  sendReminder: (id, requesterLoginId) => req('POST', `/projects/${id}/remind`, { requester_login_id: requesterLoginId }),
  sendConfirmReminder: (id) => req('POST', `/projects/${id}/remind-confirm`),
  getMessages: (id) => req('GET', `/projects/${id}/messages`),
  sendMessage: (id, data) => req('POST', `/projects/${id}/messages`, data),
  deleteProject: (id, requesterLoginId) => req('DELETE', `/projects/${id}${requesterLoginId ? `?requester_login_id=${encodeURIComponent(requesterLoginId)}` : ''}`),
  bulkDeleteProjects: (ids, requesterLoginId) => req('POST', '/projects/bulk-delete', { ids, requester_login_id: requesterLoginId }),
  deleteProjectsByStatus: (status, requesterLoginId) => req('POST', '/projects/delete-by-status', { status, requester_login_id: requesterLoginId }),
  getStats: () => req('GET', '/stats'),
};
