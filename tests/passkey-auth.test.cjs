const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','passkey-auth.js'),'utf8');
function createApi({secure=true,platform=true,values=new Map()}={}){
 const window={isSecureContext:secure,PublicKeyCredential:function(){}};
 window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable=async()=>platform;
 const navigator={credentials:{create(){},get(){}}};
 const localStorage={getItem:key=>values.has(key)?values.get(key):null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
 vm.runInNewContext(source,{window,navigator,localStorage});
 return window.MoneytracePasskeys;
}
function clientFor(user,overrides={}){
 const calls=[];
 const client={auth:{
  getUser:async()=>({data:{user},error:null}),
  signOut:async options=>{calls.push(['signOut',options]);return{error:null}},
  signInWithPasskey:async()=>{calls.push(['signInWithPasskey']);return{data:{user},error:null}},
  registerPasskey:async()=>{calls.push(['registerPasskey']);return{data:{id:'credential-1'},error:null}},
  passkey:{
   list:async()=>{calls.push(['list']);return{data:[{id:'credential-1',friendly_name:'Platform authenticator'}],error:null}},
   delete:async args=>{calls.push(['delete',args]);return{data:null,error:null}}
  },...overrides
 }};
 return{client,calls};
}

test('passkey support requires a secure context and WebAuthn platform',()=>{
 assert.equal(createApi({secure:false}).isSupported(),false);
 const api=createApi();
 assert.equal(api.isSupported(),true);
});

test('registration requires a normally authenticated account and platform verification',async()=>{
 const api=createApi(),{client,calls}=clientFor(null);
 await assert.rejects(api.register(client,'user-1'),/signed-in account/);
 assert.deepEqual(calls,[]);
 const anotherAccount=clientFor({id:'different-user'});
 await assert.rejects(api.register(anotherAccount.client,'user-1'),/signed-in account/);
 assert.deepEqual(anotherAccount.calls,[]);
 const authenticated=clientFor({id:'user-1'});
 await api.register(authenticated.client,'user-1');
 assert.deepEqual(authenticated.calls,[['registerPasskey']]);
 const unavailable=createApi({platform:false}),device=clientFor({id:'user-1'});
 await assert.rejects(unavailable.register(device.client,'user-1'),/no available biometric/);
 assert.deepEqual(device.calls,[]);
});

test('device unlock revokes only the current browser session and checks account ownership',async()=>{
 const api=createApi(),authenticated=clientFor({id:'user-1'});
 assert.equal(await api.lockSession(authenticated.client,'user-1'),true);
 assert.equal(JSON.stringify(authenticated.calls),JSON.stringify([['signOut',{scope:'local'}]]));
 const another=clientFor({id:'different-user'});
 await assert.rejects(api.lockSession(another.client,'user-1'),/signed-in account/);
 assert.deepEqual(another.calls,[]);
 const failed=clientFor({id:'user-1'},{signOut:async options=>{failed.calls.push(['signOut',options]);return{error:new Error('network unavailable')}}});
 await assert.rejects(api.lockSession(failed.client,'user-1'),/network unavailable/);
 assert.equal(JSON.stringify(failed.calls),JSON.stringify([['signOut',{scope:'local'}]]));
});

test('passkey sign-in invokes the authenticator flow and returns the verified session response',async()=>{
 const api=createApi(),{client,calls}=clientFor({id:'user-1'});
 const result=await api.signIn(client);
 assert.equal(result.data.user.id,'user-1');
 assert.deepEqual(calls,[['signInWithPasskey']]);
});

test('passkey unlock requirement persists locally per signed-in user',()=>{
 const values=new Map(),first=createApi({values});
 assert.equal(first.isUnlockRequired('user-1'),false);
 assert.equal(first.setUnlockRequired('user-1',true),true);
 const afterReload=createApi({values});
 assert.equal(afterReload.isUnlockRequired('user-1'),true);
 assert.equal(afterReload.isUnlockRequired('user-2'),false);
 afterReload.setUnlockRequired('user-1',false);
 assert.equal(createApi({values}).isUnlockRequired('user-1'),false);
});

test('passkey management is scoped to the current account and removes only the chosen credential',async()=>{
 const api=createApi(),{client,calls}=clientFor({id:'user-1'});
 assert.equal((await api.list(client,'user-1'))[0].id,'credential-1');
 await assert.rejects(api.list(client,'another-user'),/signed-in account/);
 await api.remove(client,'user-1','credential-1');
 assert.equal(JSON.stringify(calls),JSON.stringify([['list'],['delete',{passkeyId:'credential-1'}]]));
});

test('login fallback and bilingual security controls are present',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 const app=fs.readFileSync(path.join(__dirname,'..','app.js'),'utf8');
 const security=fs.readFileSync(path.join(__dirname,'..','moneytrace-security-center.js'),'utf8');
 const language=fs.readFileSync(path.join(__dirname,'..','language.js'),'utf8');
 assert.match(html,/id="gatePasskey"/);
 assert.match(html,/id="authSubmit"[^>]*type="submit"/);
 assert.match(html,/id="authSignup"[^>]*type="button"/);
 assert.match(app,/experimental:\{passkey:true\}/);
 assert.match(app,/isUnlockRequired\(data\.session\.user\.id\)/);
 assert.match(security,/register\(client,user\.id\)/);
 assert.match(security,/api\.remove\(client,user\?\.id/);
 assert.match(app,/MoneytracePasskeys\.lockSession\(client,lockedUserId\)/);
 for(const phrase of ['התחברות עם מפתח גישה / ביומטריה','דרישת אימות מחדש לפתיחת MONEYTRACE במכשיר הזה','כיבוי מפתח הגישה'])assert.ok(language.includes(phrase)||security.includes(phrase),`Missing Hebrew UI phrase ${phrase}`);
 assert.match(language,/Sign in with passkey \/ biometrics/);
 assert.match(language,/Face ID, a fingerprint/);
});
