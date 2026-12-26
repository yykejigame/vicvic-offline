'use strict';
const {chromium}=require(process.env.PW),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--disable-background-networking']});
 try{
 const page=await browser.newPage({viewport:{width:365,height:780}});
 const projects=Array.from({length:13},(_,i)=>({id:'synthetic-'+i,title:'长片名'.repeat(30)+i,episode:1,progress:'待核对',next:'核对项目'}));
 await page.route('**/*',r=>r.request().url().endsWith('/drama/list')?r.fulfill({json:{obj:{items:projects}}}):r.fulfill({contentType:'text/html',body:'<main></main><textarea data-testid="chat-input"></textarea>'}));
 await page.goto('http://127.0.0.1:8177/');
 await page.addScriptTag({path:path.resolve(process.argv[2],'dialog-ui.js')});
 await page.evaluate(()=>{window.__vicvicApiBase=location.origin;window.VicShelf(document.querySelector('main'),{projectId:null})});
 await page.locator('.vv-project').first().waitFor();
 assert.equal(await page.locator('.vv-project').count(),3);
 await page.getByText('全部历史项目').click();await page.locator('dialog .vv-project').first().waitFor();
 assert.equal(await page.locator('dialog .vv-project').count(),13);
 assert(await page.evaluate(()=>[document.body,document.querySelector('dialog')].every(x=>x.scrollWidth<=x.clientWidth+1)));
 await page.locator('dialog').screenshot({path:'narrow.png'});
 await page.keyboard.press('Escape');await page.getByText('新建短剧',{exact:true}).first().click();
 assert.equal(await page.locator('textarea').inputValue(),'新建故事：');
 console.log('PASS Chromium 365px blank recent=3 all=13 long titles no horizontal overflow, escape, new prefix only');
 }finally{await browser.close()}
})();
