const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const businessMode = fs.readFileSync(path.join(root, 'business-mode.js'), 'utf8');
const businessUi = fs.readFileSync(path.join(root, 'business-ui-helpers.js'), 'utf8');
const adapter = require('../business-shared-workspaces.js');

test('shared Business Mode renders team controls only when shared workspaces are active', () => {
  assert.match(businessMode, /sharedWorkspaceModeActive\?renderTeamManagement\(\):''/);
  assert.match(businessMode, /function renderTeamManagement\(\)/);
  assert.match(businessMode, /function refreshTeamManagement\(\)/);
});

test('team invitation UI exposes role-limited creation, one-time link and token acceptance', () => {
  assert.match(businessMode, /sharedBusinessRole\(\)==='owner'\?\['admin','accountant','bookkeeper','viewer'\]/);
  assert.match(businessMode, /createInvitationUrl\(window\.location\.origin\+window\.location\.pathname,invitation\.token\)/);
  assert.match(businessMode, /sendBusinessInvitationEmail\(invitation\.invitationId\)/);
  assert.match(businessMode, /ההזמנה נשלחה בדוא״ל/);
  assert.match(businessMode, /acceptInvitation\(token\)/);
  assert.match(businessMode, /get\("mt_invite"\)/);
  assert.match(businessMode, /f.id!=='bizTeamAcceptForm'/);
});

test('team UI delegates permission enforcement and invitation operations to the shared workspace API', () => {
  assert.match(businessMode, /session.listMembers\(\)/);
  assert.match(businessMode, /session.listInvitations\(\)/);
  assert.match(businessMode, /sharedWorkspaceSession.revokeInvitation\(/);
  assert.match(businessMode, /sharedWorkspaceSession.createInvitation\(/);
});

test('successful invite acceptance removes the one-time bearer token from the browser URL', () => {
  assert.match(businessMode, /function clearTeamInvitationTokenFromUrl\(\)/);
  assert.match(businessMode, /url\.searchParams\.delete\('mt_invite'\)/);
  assert.match(businessMode, /window\.history\.replaceState\(window\.history\.state/);
  assert.match(businessMode, /acceptInvitation\(token\);clearTeamInvitationTokenFromUrl\(\)/);
});

test('invitation adapter validates token UUID and does not expose tokens in invitation listings', async () => {
  const calls = [];
  const api = adapter.create({ rpc: async (name, args) => {
    calls.push({name,args});
    if (name === 'mt_list_business_invitations') return {data:[{invitation_id:'11111111-1111-4111-8111-111111111111',email:'team@example.com',role:'viewer'}],error:null};
    if (name === 'mt_accept_business_invitation') return {data:'22222222-2222-4222-8222-222222222222',error:null};
    return {data:null,error:null};
  }});
  const invitations = await api.listInvitations('33333333-3333-4333-8333-333333333333');
  assert.equal(invitations[0].token, undefined);
  assert.equal(await api.acceptInvitation('44444444-4444-4444-8444-444444444444'), '22222222-2222-4222-8222-222222222222');
  await assert.rejects(api.acceptInvitation('not-a-token'), /valid business or invitation ID/);
  assert.equal(calls.at(-1).name, 'mt_accept_business_invitation');
});

test('member management controls are role-gated and delegate to the session API', () => {
  assert.match(businessUi, /function canManageTeamMember\(actorRole,member,actorId\)/);
  assert.match(businessUi, /member\.role==='owner'\|\|String\(member\.userId\)===String\(actorId\|\|''\)/);
  assert.match(businessUi, /actorRole==='admin'&&member\.role!=='admin'/);
  assert.match(businessMode, /data-biz-remove-member/);
  assert.match(businessMode, /data-biz-member-role/);
  assert.match(businessMode, /sharedWorkspaceSession\.removeMember\(/);
  assert.match(businessMode, /sharedWorkspaceSession\.setMemberRole\(/);
  assert.match(businessMode, /הסרה מהעסק/);
});
