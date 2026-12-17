// Synthetic CSS contract: real Portal styles, no authentication/network or personal data.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
const files = ["src/assets/group-token-adapter.css","src/assets/brand-colours.css","src/styles.css","src/academy-brand-theme.css","src/portal-entry-theme.css","src/academy-workspace.css","src/student-experience.css","src/learner-discovery.css","src/jobs/workspace.css","src/portal-sidebar.css","src/lms-workspace.css","src/learner-onboarding.css"];
const css = files.map(file=>readFileSync(new URL('../../../'+file,import.meta.url),'utf8').replace(/^@import[^;]+;\s*$/gm,'')).join('\n');
const html = '<main><button id="generic">Continue</button><input aria-label="Example"><section class="academy-login" id="entry"><button id="entry-action" style="background:var(--entry-action);color:var(--entry-on-action)">Sign in</button><span class="academy-entry-logo-light">Light mark</span><span class="academy-entry-logo-dark">Dark mark</span></section><section class="aw-shell"><div class="aw-sidebar"><button class="aw-nav-link is-active">Staff</button></div><div class="aw-welcome"><button class="aw-action">Open workspace</button></div></section><section class="student-shell"><div class="student-hero-card"><div class="student-action-row"><button>Learn</button></div></div><div class="student-course-art">Course</div><button class="student-nav-item active">Home</button></section><section class="jobs-workspace"><div class="jw-coach"><button>Coach</button></div><button id="jobs-action">Search</button></section><section class="lms-workspace"><button id="lms-action">Enroll</button></section><section class="learner-onboarding"><div class="learner-onboarding__actions"><button type="submit">Continue</button></div></section></main>';
const light='rgb(255, 255, 255)', dark='rgb(17, 17, 17)', darkText='rgb(245, 245, 245)';
const browser = await chromium.launch({headless:true});
try {
  for(const os of ['light','dark']) for(const width of [375,1440]) for(const [theme,swa] of [['',''],['light',''],['dark',''],['system','light'],['system','dark'],['light','dark'],['dark','light']]){
    const context=await browser.newContext({viewport:{width,height:900},colorScheme:os,reducedMotion:'reduce'});
    const page=await context.newPage();
    // Use a standards-mode document with the explicit preference set before CSS parsing.
    const attributes=(theme?' data-theme="'+theme+'"':'')+(swa?' data-swa-theme="'+swa+'"':'');
    await page.setContent('<!doctype html><html'+attributes+'><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style></head><body>'+html+'</body></html>');
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const effective=['light','dark'].includes(theme)?theme:swa||os;
    const label=[os,width,theme||'unset',swa||'unset'].join(' ');
    const colour=(selector,key)=>page.locator(selector).first().evaluate((el,k)=>getComputedStyle(el)[k],key);
    const canvas=effective==='light'?light:dark, action=effective==='light'?dark:darkText, onAction=effective==='light'?light:dark;
    const rootRoles=await page.evaluate(()=>Object.fromEntries(['--sk-bg','--academy-bg','--sk-action','--sk-on-action'].map(k=>[k,getComputedStyle(document.documentElement).getPropertyValue(k).trim().toLowerCase()])));
    assert.equal(rootRoles['--sk-bg'],effective==='light'?'#ffffff':'#111111',label+' canonical canvas '+JSON.stringify(rootRoles));
    assert.equal(rootRoles['--academy-bg'],rootRoles['--sk-bg'],label+' Academy alias');
    assert.equal(await colour('body','backgroundColor'),canvas,label+' canvas '+JSON.stringify(rootRoles));
    assert.equal(await colour('body','backgroundImage'),'none',label+' no decorative gradient');
    for(const sel of ['#generic','#entry-action','#jobs-action','#lms-action','.learner-onboarding button','.student-nav-item.active']){
      assert.equal(await colour(sel,'backgroundColor'),action,label+' '+sel+' action');
      assert.equal(await colour(sel,'color'),onAction,label+' '+sel+' on-action');
    }
    for(const sel of ['.aw-welcome','.student-hero-card','.student-course-art','.jw-coach']){
      assert.equal(await colour(sel,'backgroundColor'),dark,label+' '+sel+' Carbon');
      assert.equal(await colour(sel,'backgroundImage'),'none',label+' '+sel+' no gradient');
    }
    for(const sel of ['.aw-welcome button','.student-hero-card button','.jw-coach button','.aw-nav-link.is-active']){
      assert.equal(await colour(sel,'backgroundColor'),light,label+' '+sel+' inverse action');
      assert.equal(await colour(sel,'color'),dark,label+' '+sel+' inverse foreground');
    }
    assert.equal(await page.locator('.academy-entry-logo-light').isVisible(),effective==='light',label+' normal logo');
    assert.equal(await page.locator('.academy-entry-logo-dark').isVisible(),effective==='dark',label+' inverse logo');
    await page.locator('.student-shell').evaluate(el=>el.dataset.learnerPalette='teal');
    assert.match(await colour('.student-hero-card','backgroundImage'),/linear-gradient/,label+' selected palette preserved');
    await context.close();
    console.log('PASS '+label);
  }
} finally { await browser.close(); }
