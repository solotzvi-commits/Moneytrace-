const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const app=fs.readFileSync(require.resolve('../app.js'),'utf8');
const language=fs.readFileSync(require.resolve('../language.js'),'utf8');

test('sign-in screen shows compact Google, Apple, and fingerprint/passkey actions',()=>{
 assert.match(html,/<div id="gateSocialActions" hidden class="auth-social-actions"/);
 assert.match(html,/<button id="gateGoogle" class="auth-social-button"/);
 assert.match(html,/<button id="gateApple" class="auth-social-button"/);
 assert.match(html,/<button id="gatePasskey" class="auth-social-button"[^>]*hidden/);
 for(const brandColor of ['#4285F4','#34A853','#FBBC05','#EA4335'])assert.ok(html.includes(brandColor));
 assert.match(html,/aria-label="המשך עם Apple"/);
 assert.match(html,/aria-label="התחברות עם טביעת אצבע או מפתח גישה"/);
 assert.match(html,/href="auth-social.css"/);
});

test('Apple sign-in uses Supabase OAuth and the canonical callback',()=>{
 assert.match(app,/startSocialSignIn\(appleButton,'apple','Apple'\)/);
 assert.match(app,/function authRedirectUrl\(\)/);
 assert.match(app,/signInWithOAuth\(\{provider,options:\{redirectTo:authRedirectUrl\(\)\}\}\)/);
 assert.match(app,/new URL\('https:\/\/solotzvi-commits\.github\.io\/Moneytrace-\/'\)/);
 assert.match(app,/if\(gateSocialActions\)gateSocialActions\.hidden=false/);
 assert.match(app,/if\(gateSocialActions\)gateSocialActions\.hidden=true/);
});

test('fingerprint action uses the existing Supabase passkey authenticator flow',()=>{
 assert.match(app,/window\.MoneytracePasskeys\.signIn\(client\)/);
 assert.match(app,/passkeyButton\.hidden=!window\.MoneytracePasskeys\?\.isSupported\(\)/);
});

test('new social sign-in labels are translated to English',()=>{
 for(const phrase of ['המשך עם Apple','טביעת אצבע / מפתח גישה','התחברות עם טביעת אצבע או מפתח גישה'])assert.ok(language.includes(phrase));
});
