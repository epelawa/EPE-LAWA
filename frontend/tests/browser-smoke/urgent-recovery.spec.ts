import {test,expect} from '@playwright/test';
for(const width of [320,375,768,1024,1440]){
 test(`diagnostics preserves saved work and stays usable at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/diagnostics');
  await page.evaluate(()=>localStorage.setItem('urgent-recovery-private-fixture','saved-draft-sentinel'));
  await expect(page.getByRole('heading',{name:'Diagnostics & recovery',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Run diagnostics',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Website responded to the liveness check'})).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('urgent-recovery-private-fixture'))).toBe('saved-draft-sentinel');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await expect(page.getByRole('button',{name:'Run diagnostics',exact:true})).toBeEnabled();
 });
}
test('unreachable health check is unknown/unavailable, never a successful recovery',async({page})=>{
 await page.goto('/diagnostics');await page.route('**/api/health',route=>route.abort());
 await page.getByRole('button',{name:'Run diagnostics',exact:true}).click();
 await expect(page.getByRole('status').filter({hasText:'Website could not be reached'})).toBeVisible();
 await expect(page.getByText(/No blanket cache clear/)).toBeVisible();
});
