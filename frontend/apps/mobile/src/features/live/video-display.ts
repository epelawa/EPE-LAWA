/** Inline display controls shared by the native viewer and admin camera WebViews.
 * They change only layout; never replace a video, camera track or WebRTC session.
 */
export const VIDEO_DISPLAY_STYLE = `
#display-controls{position:fixed;z-index:20;top:6px;left:6px;right:6px;display:flex;justify-content:flex-end;flex-wrap:wrap;gap:4px}
#display-controls button{min-height:44px;padding:6px 8px;background:#0A1023;color:#fff;border:1px solid #A7C5F5;border-radius:8px;font:600 11px system-ui}
#display-controls button:focus-visible{outline:3px solid #A7C5F5;outline-offset:2px}
#display-note{position:fixed;z-index:21;bottom:48px;left:8px;right:8px;background:#17264A;color:white;border-radius:8px;padding:8px;font:13px/1.4 system-ui}
#display-note:empty{display:none}`;
export const VIDEO_DISPLAY_HTML = `<div id="display-controls" role="group" aria-label="Video display controls"><button type="button" id="display-portrait">Portrait fullscreen</button><button type="button" id="display-landscape">Landscape fullscreen</button><button type="button" id="display-rotate" aria-label="Rotate video 90 degrees">Rotate</button><button type="button" id="display-exit" hidden>Exit fullscreen</button></div><p id="display-note" role="status"></p>`;
export const VIDEO_DISPLAY_SCRIPT = `
(function(){
 var angle=0, mode="landscape", serial=0, locked=false;
 var video=document.getElementById("v"), note=document.getElementById("display-note"), exit=document.getElementById("display-exit");
 function size(){
  var quarter=angle%180!==0,w=quarter?innerHeight:innerWidth,h=quarter?innerWidth:innerHeight,ratio=mode==="portrait"?9/16:16/9;
  w=Math.min(w,h*ratio);h=w/ratio;
  video.style.position="absolute";video.style.inset="auto";video.style.left="50%";video.style.top="50%";
  video.style.width=w+"px";video.style.height=h+"px";video.style.objectFit="contain";
  video.style.transform="translate(-50%,-50%) rotate("+angle+"deg)";
 }
 function release(){if(locked){try{screen.orientation.unlock();}catch(e){}locked=false;}}
 async function enter(next){
  var ticket=++serial;mode=next;angle=0;note.textContent="";size();
  try{
   if(!document.documentElement.requestFullscreen){
    if(video.webkitEnterFullscreen){video.webkitEnterFullscreen();note.textContent="Rotate your device in the native player.";}
    else note.textContent="Fullscreen is unavailable here. Rotate still works in this view.";
    return;
   }
   if(!document.fullscreenElement)await document.documentElement.requestFullscreen();
   if(ticket!==serial||document.fullscreenElement!==document.documentElement)return;
   if(screen.orientation&&screen.orientation.lock){try{await screen.orientation.lock(next);locked=true;if(ticket!==serial||!document.fullscreenElement)release();}catch(e){note.textContent="Rotate your device manually; orientation lock is unavailable.";}}
   else note.textContent="Rotate your device manually; orientation lock is unavailable.";
  }catch(e){note.textContent="Fullscreen could not open. Rotate still works here.";}
 }
 document.getElementById("display-portrait").onclick=function(){enter("portrait");};
 document.getElementById("display-landscape").onclick=function(){enter("landscape");};
 document.getElementById("display-rotate").onclick=function(){angle=(angle+90)%360;size();};
 exit.onclick=function(){if(document.fullscreenElement)document.exitFullscreen().catch(function(){note.textContent="Use the system Back or fullscreen exit control.";});};
 document.addEventListener("fullscreenchange",function(){exit.hidden=!document.fullscreenElement;if(!document.fullscreenElement){serial++;release();}size();});
 window.addEventListener("resize",size);
 window.addEventListener("pagehide",function(){serial++;release();});
 size();
})();`;
