import {test,expect} from 'vitest';
import {createRequire} from 'node:module';
import {privateMonitoringEvent,monitoringDataCollection} from '../apps/main/lib/monitoring-privacy';
import {trafficLabels} from '../apps/main/lib/traffic-attribution';
import {expirableImage} from '../apps/admin/lib/image-expiry';
import {approvedRelease} from '../apps/mobile/src/features/library/release-notes';
import {referenceSlotWidth,computeNavLayout,TAB_ACTIVE_COLORS} from '../apps/mobile/src/features/navigation/nav-fit';
import {validateItanPdf} from '../apps/main/lib/itan-pdf';
const requireMain=createRequire(new URL('../apps/main/package.json',import.meta.url));
const {PDFDocument,PDFName}=requireMain('pdf-lib');
test('monitoring removes request, identities, free-form data and URL secrets',()=>{
 const input={event_id:'id',level:'error',release:'release',type:'error',user:{email:'private@example.invalid'},request:{headers:{Authorization:'secret'}},message:'private@example.invalid',extra:{secret:'private'},arbitrary:'private',exception:{values:[{type:'TypeError',value:'private',stacktrace:{frames:[{filename:'https://site.invalid/_next/static/a.js?token=secret',lineno:42,vars:{private:'secret'}}]}}]}};
 const result=privateMonitoringEvent(input);const json=JSON.stringify(result);
 expect(json).not.toMatch(/private|secret|Authorization|site.invalid/);
 expect(json).toContain('/_next/static/a.js');expect(result.release).toBe('release');
 expect(monitoringDataCollection.httpBodies).toEqual([]);expect(monitoringDataCollection.genAI).toEqual({inputs:false,outputs:false});
});
test('traffic attribution uses only fixed families and explicitly unverified hints',()=>{
 const result=trafficLabels('/api/mobile/private-member-id?secret=sensitive',new Headers({'user-agent':'HeadlessChrome sensitive'}));
 expect(result).toEqual({family:'mobile_api',caller:'automation_hint'});
 expect(JSON.stringify(result)).not.toMatch(/sensitive|secret|member/);
});
test('image candidates require a supported image, known old timestamp and managed key',()=>{
 const now=Date.parse('2026-11-26T12:00:00Z');const image={key:'media/covers/a.webp',uploaded:new Date(now-5*3600000).toISOString(),contentType:'image/webp'};
 expect(expirableImage(image,now)).toBe(true);
 for(const patch of [{key:'db-backups/a.webp'},{key:'media/../a.webp'},{uploaded:null},{uploaded:new Date(now+1).toISOString()},{uploaded:new Date(now-5*3600000+1).toISOString()},{key:'documents/a.pdf',contentType:'application/pdf'}])expect(expirableImage({...image,...patch},now)).toBe(false);
});
test('release drafts cannot invent a publication date or advertise on an unknown version',()=>{
 expect(approvedRelease(undefined,undefined,'1.0.0')).toBe(null);
 expect(approvedRelease('urgent-first-delivery','2099-01-01','1.0.0')).toBe(null);
 expect(approvedRelease('urgent-first-delivery','2026-02-30','1.0.0')).toBe(null);
 expect(approvedRelease('urgent-first-delivery','2026-11-26','bad')).toBe(null);
 expect(approvedRelease('urgent-first-delivery','2026-11-26','1.0.1',Date.parse('2026-11-26T12:00Z'))?.items.length).toBe(3);
});
test('reference navigation shrinks when consolidated, has distinct tab tints and stable readable targets',()=>{
 const full=computeNavLayout({width:412,height:900,textScale:1,userMore:null});
 const reduced=computeNavLayout({width:412,height:900,textScale:1,userMore:['news','square','itan','discover','radio']});
 expect(reduced.pillWidth).toBeLessThan(full.pillWidth);expect(reduced.pill).toEqual(['home']);expect(reduced.more).toHaveLength(5);
 expect(referenceSlotWidth('Itan Ilu Mi',1.5)).toBeGreaterThanOrEqual(64);
 expect(new Set(Object.values(TAB_ACTIVE_COLORS)).size).toBe(Object.keys(TAB_ACTIVE_COLORS).length);
});
test('PDF worker accepts a bounded passive original and rejects active/corrupt/oversized files',async()=>{
 const pdf=await PDFDocument.create();pdf.addPage();const bytes=await pdf.save();
 expect(await validateItanPdf(bytes)).toEqual({pages:1});
 const active=await PDFDocument.create();active.addPage();active.catalog.set(PDFName.of('OpenAction'),active.context.obj({S:'JavaScript',JS:'app.alert("fixture")'}));
 await expect(validateItanPdf(await active.save())).rejects.toThrow(/validated/);
 await expect(validateItanPdf(new Uint8Array(2097153))).rejects.toThrow(/oversized/);
 await expect(validateItanPdf(new TextEncoder().encode('%PDF-1.7 bogus %%EOF'))).rejects.toThrow();
});

test('unapproved release notes never open the automatic sheet',async()=>{
 const {readFile}=await import('node:fs/promises');
 const text=await readFile(new URL('../apps/mobile/src/features/library/whats-new.tsx',import.meta.url),'utf8');
 expect(text.indexOf('if (!CURRENT_RELEASE) return')).toBeLessThan(text.indexOf('markSeen(NOTES_KEY)'));
});
