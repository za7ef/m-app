// One story in the «شورتس» feed: YouTube's official IFrame player (youtube-nocookie), nothing of YouTube's
// branding hidden or covered and no ad blocking inside it. controls=0 (an official option) so a vertical swipe
// over the video goes to our pager; taps are sent to the player through the IFrame API.
// The page is loaded with an https baseUrl: YouTube refuses embeds without a referrer (error 153).
// Captions: cc_load_policy/cc_lang_pref/hl in the app language; on apiChange we pick the app-language track,
// else ask YouTube to auto-translate the first track (works only where YouTube allows it for that video).
import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

const ORIGIN = 'https://za7ef.github.io';
const html = (id, start, lang, muted, ccp) => `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;padding:0;background:#000;overflow:hidden;height:100%;width:100%}#p,#p iframe{position:absolute;inset:0;width:100%;height:100%;border:0;pointer-events:none}</style></head>
<body><div id="p"></div><script src="https://www.youtube.com/iframe_api"></script><script>
var pl,ready=false,want=false,pre=false,S=${Math.max(0, Math.floor(start || 0))},muted=${muted ? 'true' : 'false'},ccDone=false,L='${lang}',P=${JSON.stringify(ccp || { mode: 'auto' })};
function post(m){window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m))}
function size(){try{if(P.size!=null)pl.setOption('captions','fontSize',P.size)}catch(e){}}
function cc(){if(ccDone||!pl||!pl.getOption)return;try{
if(P.mode==='off'){ccDone=true;try{pl.setOption('captions','track',{})}catch(e){}try{pl.unloadModule('captions')}catch(e){}post({cc:'off'});return}
var tr=pl.getOption('captions','tracklist')||[];if(!tr.length)return;ccDone=true;size();
if(P.mode==='track'||P.mode==='tr'){var b=tr.find(function(t){return t.languageCode===P.code})||tr.find(function(t){return t.is_translateable})||tr[0];
pl.setOption('captions','track',P.mode==='tr'?{languageCode:b.languageCode,translationLanguage:{languageCode:P.to}}:{languageCode:b.languageCode});post({cc:P.mode,lang:b.languageCode});return}
var mine=tr.find(function(t){return (t.languageCode||'').split('-')[0]===L});
if(mine){pl.setOption('captions','track',{languageCode:mine.languageCode});post({cc:'native',lang:mine.languageCode});return}
var src=tr.find(function(t){return t.is_translateable})||tr[0];
pl.setOption('captions','track',{languageCode:src.languageCode,translationLanguage:{languageCode:L}});
setTimeout(function(){var c=pl.getOption('captions','track')||{};post({cc:(c.translationLanguage&&c.translationLanguage.languageCode===L)?'translated':'source',lang:c.languageCode||src.languageCode})},1500)}catch(e){post({cc:'err',e:String(e).slice(0,80)})}}
function onYouTubeIframeAPIReady(){pl=new YT.Player('p',{videoId:'${id}',host:'https://www.youtube-nocookie.com',
playerVars:{autoplay:0,mute:${muted ? 1 : 0},controls:0,disablekb:1,enablejsapi:1,fs:0,playsinline:1,rel:0,iv_load_policy:3,modestbranding:1,start:${Math.max(0, Math.floor(start || 0))},cc_load_policy:1,cc_lang_pref:L,hl:L,origin:'${ORIGIN}'},
events:{onReady:function(){ready=true;post({ready:1,d:pl.getDuration()});if(want)go();else{pre=true;pl.mute();pl.playVideo()}},
onStateChange:function(e){if(pre){if(e.data===1){pre=false;pl.pauseVideo();pl.seekTo(S,true);if(!muted)pl.unMute();post({pre:1})}return}post({st:e.data});if(e.data===1){cc()}},
onApiChange:function(){cc()},
onError:function(e){post({err:e.data})}}})}
function go(){if(!pl)return;pre=false;if(muted)pl.mute();else{pl.unMute();pl.setVolume(100)}pl.playVideo();
setTimeout(function(){if(want&&pl.getPlayerState&&pl.getPlayerState()!==1&&!muted){muted=true;pl.mute();pl.playVideo();post({forcedMute:1})}},2500)}
window.cmd=function(c,a){
if(c==='ccInfo'){try{if(pl&&pl.loadModule)pl.loadModule('captions')}catch(e){}setTimeout(function(){var o={tracks:[],langs:[],cur:null};try{o.tracks=(pl.getOption('captions','tracklist')||[]).map(function(t){return {code:t.languageCode,name:t.displayName||t.languageName||t.languageCode,kind:t.kind||'',tr:!!t.is_translateable}});o.langs=(pl.getOption('captions','translationLanguages')||[]).map(function(t){return {code:t.languageCode,name:t.languageName||t.languageCode}});o.cur=pl.getOption('captions','track')||null;o.size=pl.getOption('captions','fontSize')}catch(e){o.e=String(e).slice(0,80)}post({ccInfo:o})},400);return}
if(c==='cc'){P=a||{mode:'auto'};ccDone=false;if(P.mode!=='off'){try{pl.loadModule('captions')}catch(e){}}cc();setTimeout(function(){if(!ccDone)cc()},800);return}
if(c==='ccSize'){P.size=a;size();setTimeout(function(){var v=null;try{v=pl.getOption('captions','fontSize')}catch(e){}post({ccSize:v})},300);return}want=c==='play'?true:c==='pause'?false:want;if(!ready)return;
if(c==='play')go();else if(c==='pause')pl.pauseVideo();else if(c==='seek')pl.seekTo(a,true);else if(c==='mute'){muted=!!a;if(muted)pl.mute();else{pl.unMute();pl.setVolume(100)}}
else if(c==='toggle'){if(pl.getPlayerState()===1){want=false;pl.pauseVideo()}else{want=true;go()}}};
setInterval(function(){if(ready&&pl.getCurrentTime&&want)post({t:pl.getCurrentTime(),d:pl.getDuration()})},1000);
</script></body></html>`;

const YtShort = forwardRef(function YtShort({ id, start, lang, muted, ccPref, onMsg }, ref) {
  const web = useRef(null);
  const src = useRef({ html: html(id, start, lang, muted, ccPref), baseUrl: ORIGIN }).current; // built once: never reloads on re-render
  useImperativeHandle(ref, () => ({
    cmd: (c, a) => web.current?.injectJavaScript(`window.cmd&&window.cmd(${JSON.stringify(c)},${JSON.stringify(a ?? null)});true;`),
  }), []);
  return (
    <WebView ref={web} source={src} originWhitelist={['*']} style={[StyleSheet.absoluteFill, { backgroundColor: 'transparent' }]}
      containerStyle={{ backgroundColor: 'transparent' }} pointerEvents="none"
      scrollEnabled={false} bounces={false} allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false} allowsFullscreenVideo={false}
      javaScriptEnabled domStorageEnabled setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(r) => r.isTopFrame === false || r.url.startsWith(ORIGIN) || r.url === 'about:blank'} // no navigating away
      onMessage={(e) => { try { onMsg?.(JSON.parse(e.nativeEvent.data)); } catch {} }} />
  );
});

export default YtShort;
