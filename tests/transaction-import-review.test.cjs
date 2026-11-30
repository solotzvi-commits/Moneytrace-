const test=require('node:test');
const assert=require('node:assert/strict');
const review=require('../transaction-import-review.js');
const tx=(overrides={})=>({id:'imported-id',description:'Shufersal Deal',category:'Food',date:'2026-11-20',type:'expense',amount:48.9,...overrides});

test('re-importing the same statement marks existing transactions as possible duplicates and excludes them by default',()=>{
 const result=review.createReview([tx(),tx({id:'second',description:'Coffee Shop',amount:18})],[tx({id:'saved'})]);
 assert.equal(result.totalCount,2);assert.equal(result.duplicateCount,1);assert.equal(result.newCount,1);
 assert.equal(result.items[0].isDuplicate,true);assert.equal(result.items[0].matchType,'existing');assert.equal(result.items[0].selected,false);
 assert.equal(result.items[1].isDuplicate,false);assert.equal(result.items[1].selected,true);
});
test('overlapping statements keep new rows and flag only rows already present',()=>{
 const result=review.createReview([tx({description:'SHUFERSAL-DEAL'}),tx({description:'Electric Company',amount:221.4})],[tx({id:'saved'})]);
 assert.deepEqual(result.items.map(item=>item.isDuplicate),[true,false]);assert.equal(result.items[1].selected,true);
});
test('similar merchant descriptions match despite case, punctuation and added merchant detail',()=>{
 assert.equal(review.comparable(tx({description:'SHUFERSAL DEAL'}),tx({description:'Shufersal-Deal'})),true);
 assert.equal(review.comparable(tx({description:'Shufersal'}),tx({description:'Shufersal Deal'})),true);
});
test('legitimate different purchases are not classified as duplicates',()=>{
 assert.equal(review.comparable(tx({description:'Cafe North'}),tx({description:'Pharmacy Center'})),false);
 assert.equal(review.comparable(tx({description:'Cafe North',amount:25}),tx({description:'Cafe North',amount:26})),false);
 assert.equal(review.comparable(tx({description:'Cafe North',date:'2026-11-20'}),tx({description:'Cafe North',date:'2026-11-21'})),false);
 assert.equal(review.comparable(tx({description:'Cafe North',type:'expense'}),tx({description:'Cafe North',type:'income'})),false);
});
test('identical repeated rows inside one imported file are reviewable, not silently discarded',()=>{
 const result=review.createReview([tx({id:'one'}),tx({id:'two'})],[]);
 assert.deepEqual(result.items.map(item=>item.isDuplicate),[false,true]);assert.deepEqual(result.items.map(item=>item.selected),[true,false]);
});
test('account or currency differences prevent a cross-account duplicate match when both are known',()=>{
 assert.equal(review.comparable(tx({accountId:'checking'}),tx({accountId:'savings'})),false);
 assert.equal(review.comparable(tx({currency:'ILS'}),tx({currency:'USD'})),false);
});
test('empty descriptions and invalid amounts are never treated as duplicates',()=>{
 assert.equal(review.comparable(tx({description:''}),tx({description:''})),false);
 assert.equal(review.comparable(tx({amount:NaN}),tx({amount:NaN})),false);
});
test('the review API does not mutate incoming or existing transactions',()=>{
 const incoming=[tx()],existing=[tx({id:'saved'})],beforeIncoming=JSON.stringify(incoming),beforeExisting=JSON.stringify(existing);
 review.createReview(incoming,existing);assert.equal(JSON.stringify(incoming),beforeIncoming);assert.equal(JSON.stringify(existing),beforeExisting);
});
