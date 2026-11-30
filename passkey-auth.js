/* WebAuthn passkey integration. The browser/OS owns biometric capture and storage. */
(()=>{'use strict';
function isSupported(){
 return window.isSecureContext===true&&typeof window.PublicKeyCredential==='function'&&!!navigator.credentials;
}
function lockPreferenceKey(userId){return 'moneytrace_passkey_unlock_v1_'+String(userId||'')}
function isUnlockRequired(userId){try{return !!userId&&localStorage.getItem(lockPreferenceKey(userId))==='1'}catch{return false}}
function setUnlockRequired(userId,enabled){
 if(!userId)return false;
 try{if(enabled)localStorage.setItem(lockPreferenceKey(userId),'1');else localStorage.removeItem(lockPreferenceKey(userId));return true}catch{return false}
}
async function platformAuthenticatorAvailable(){
 if(!isSupported()||typeof window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable!=='function')return false;
 try{return await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()}catch{return false}
}
async function requireCurrentUser(client,expectedUserId){
 if(typeof expectedUserId!=='string'||!expectedUserId)throw new Error('Expected authenticated user ID is required');
 if(!client?.auth?.getUser)throw new Error('Authentication service unavailable');
 const {data,error}=await client.auth.getUser();
 if(error)throw error;
 if(!data?.user||expectedUserId&&data.user.id!==expectedUserId)throw new Error('A signed-in account is required');
 return data.user;
}
async function lockSession(client,expectedUserId){
 await requireCurrentUser(client,expectedUserId);
 if(typeof client.auth.signOut!=='function')throw new Error('Local session sign-out is unavailable');
 const {error}=await client.auth.signOut({scope:'local'});
 if(error)throw error;
 return true;
}
async function signIn(client){
 if(!isSupported())throw new Error('Passkeys are unavailable in this browser context');
 if(typeof client?.auth?.signInWithPasskey!=='function')throw new Error('Passkey sign-in is unavailable in the authentication client');
 return client.auth.signInWithPasskey();
}
async function register(client,userId){
 await requireCurrentUser(client,userId);
 if(!await platformAuthenticatorAvailable())throw new Error('This device has no available biometric or screen-lock authenticator');
 if(typeof client.auth.registerPasskey!=='function')throw new Error('Passkey registration is unavailable in the authentication client');
 return client.auth.registerPasskey();
}
async function list(client,userId){
 await requireCurrentUser(client,userId);
 if(typeof client?.auth?.passkey?.list!=='function')throw new Error('Passkey management is unavailable in the authentication client');
 const {data,error}=await client.auth.passkey.list();
 if(error)throw error;
 return Array.isArray(data)?data:[];
}
async function remove(client,userId,passkeyId){
 await requireCurrentUser(client,userId);
 if(typeof passkeyId!=='string'||!passkeyId)throw new Error('Passkey identifier is required');
 if(typeof client?.auth?.passkey?.delete!=='function')throw new Error('Passkey management is unavailable in the authentication client');
 return client.auth.passkey.delete({passkeyId});
}
window.MoneytracePasskeys={isSupported,platformAuthenticatorAvailable,isUnlockRequired,setUnlockRequired,lockSession,signIn,register,list,remove};
})();
