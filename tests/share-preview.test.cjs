const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const root=path.join(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');
const appUrl='https://solotzvi-commits.github.io/Moneytrace-/';
const iconUrl=appUrl+'assets/icon-512.png';

test('share previews use one canonical public MONEYTRACE URL',()=>{
 assert.match(html,new RegExp('<link rel="canonical" href="'+appUrl.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'">'));
 assert.match(html,new RegExp('<meta property="og:url" content="'+appUrl.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'">'));
});

test('Open Graph metadata includes a branded title, description and existing app icon',()=>{
 assert.match(html,/property="og:type" content="website"/);
 assert.match(html,/property="og:site_name" content="MONEYTRACE"/);
 assert.match(html,/property="og:title" content="MONEYTRACE/);
 assert.match(html,/property="og:description" content="נהל הכנסות והוצאות/);
 assert.match(html,new RegExp('<meta property="og:image" content="'+iconUrl.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'">'));
 assert.match(html,/property="og:image:width" content="512"/);
 assert.match(html,/property="og:image:height" content="512"/);
});

test('Twitter summary metadata and PWA cache revision are present',()=>{
 assert.match(html,/name="twitter:card" content="summary"/);
 assert.match(html,/name="twitter:image" content="https:\/\/solotzvi-commits\.github\.io\/Moneytrace-\/assets\/icon-512\.png"/);
 assert.match(worker,/moneytrace-release-v65/);
});
