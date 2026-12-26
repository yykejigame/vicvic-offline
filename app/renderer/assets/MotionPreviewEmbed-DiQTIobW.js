import{i as e}from"./chunk-aKtaBQYM.js";import{Dn as t,Ft as n,Gi as r,Ho as i,Hr as a,Jr as o,Xi as s,_a as c,lo as l,m as u,nn as d,or as f,x as p}from"./attribution-DRj9XdQa.js";import{t as m}from"./react-DSHzASGh.js";import{n as h,t as g}from"./createLucideIcon-B6m8vzUu.js";import{t as _}from"./jsx-runtime-BqYSgJeI.js";import{d as v,f as y,k as b,t as x}from"./chat-store-Sndfw-PN.js";import{n as S}from"./download-image-D9zkNuxD.js";import{A as C,D as w,E as ee,F as te,Ft as ne,I as re,L as ie,M as T,O as E,P as D,R as O,T as k,U as ae,j as A,k as j,tt as M,xt as N}from"./main-BwxsJM9o.js";import{i as P}from"./PrivateMedia-BnLS041x.js";var F=g(`flag`,[[`path`,{d:`M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528`,key:`1jaruq`}]]),I=g(`maximize`,[[`path`,{d:`M8 3H5a2 2 0 0 0-2 2v3`,key:`1dcmit`}],[`path`,{d:`M21 8V5a2 2 0 0 0-2-2h-3`,key:`1e4gt3`}],[`path`,{d:`M3 16v3a2 2 0 0 0 2 2h3`,key:`wsl5sc`}],[`path`,{d:`M16 21h3a2 2 0 0 0 2-2v-3`,key:`18trek`}]]),L=e(m(),1),R=`agent-baiban`,oe={busy:`agent.baiban.busySave`,invalid:`agent.baiban.saveInvalid`,failed:`agent.baiban.saveFailedSync`};async function se(){let e=await y.getState().syncBoard(R);return e===`ok`?!0:(e!==`conflict`&&i.error(l.t(oe[e])),!1)}function ce(e){let t=e instanceof s?e.code:void 0;return t===`agent_busy`?`agent.baiban.busySave`:t===`baiban empty`?`agent.baiban.saveEmpty`:t===`BAIBAN_BUSY_RETRY`?`agent.baiban.retryLater`:`workspace.saveFailed`}async function le(){let e=()=>r.getState().agents.find(e=>e.slug===`baiban`)?.id,t=e();return t===void 0&&(await r.getState().loadAgents(!0),t=e()),t??null}async function ue(e,t,n){let r=d.userId();try{let a=await v(()=>{if(d.userId()!==r)throw Error(`Session changed`);return o(e,t,void 0,{expectedRevision:n,expectedUserId:r})});return d.userId()===r?(M.getState().invalidate(`baiban`),i.success(l.t(a.already?`agent.baiban.alreadySaved`:`workspace.saved`)),a.already?`already`:`saved`):`failed`}catch(e){return d.userId()===r&&i.error(l.t(ce(e))),`failed`}}var de={new:`agent.baiban.busyNew`,open:`agent.baiban.busyOpen`};async function fe(e){let t=d.userId(),n=await y.getState().syncBoard(R);return t===d.userId()?n===`busy`?(i.error(l.t(de[e])),`abort`):n===`conflict`?`abort`:n!==`ok`&&e===`open`?{mode:`syncFailed`}:pe(e,n,t):`abort`}async function pe(e,t,n){try{let r=await a(n);if(d.userId()!==n)return`abort`;if(e===`new`&&!r.checkedNew)return i.error(l.t(`workspace.deckCheckFailed`)),`abort`;let o=e===`new`?r.revision:void 0;return t===`ok`?!r.empty&&!r.saved?{mode:`unsaved`,revision:o}:e===`open`?null:{mode:r.empty?`confirmEmpty`:`confirmSaved`,revision:o}:{mode:`syncFailed`,revision:o}}catch{return i.error(l.t(e===`new`?`workspace.newFailed`:`agent.baiban.openFailed`)),`abort`}}async function me(e,t,n){if(t===`cancel`)return!1;if(t===`discard`)return e.mode===`syncFailed`&&e.purpose===`open`&&y.getState().discardUnsynced(R),!0;if(n===null)return i.error(l.t(`workspace.saveFailed`)),!1;let r=await ue(n,null,e.revision);return r===`saved`||r===`already`}var z=_();function he({state:e,agent:t}){return t?e===`sync_failed`?`agent.baiban.syncFailed.new`:e===`empty`?`workspace.newEmpty`:e===`saved`?`workspace.deckSaved`:t===`image`||t===`video`?`workspace.mediaUnsaved`:`workspace.deckUnsaved`:`workspace.newConfirm`}function ge(e){let{t}=h(),{agent:r,state:i,hint:a,onAnswer:o}=e,s=(0,L.useRef)(!1),c=i===`unsaved`,l=c||i===`sync_failed`,d=r?`workspace.newTitles.${r}`:`workspace.newTitle`,f=e=>{if(!s.current){s.current=!0;try{r&&n.capture(`workspace_new_choice`,{agent:r,state:i,choice:e})}catch{}o(e)}};return(0,z.jsx)(k,{open:!0,onOpenChange:e=>{e||f(`cancel`)},children:(0,z.jsxs)(E,{className:`max-h-[90dvh] overflow-y-auto data-[size=default]:sm:max-w-md`,children:[(0,z.jsxs)(A,{children:[(0,z.jsx)(T,{children:t(i===`sync_failed`?`agent.baiban.syncFailed.title`:d)}),(0,z.jsxs)(j,{children:[t(he(e)),a?` ${t(a)}`:null]})]}),(0,z.jsxs)(C,{className:`sm:flex-wrap`,children:[(0,z.jsx)(w,{children:t(`cancel`)}),(0,z.jsx)(u,{variant:c?`outline`:`default`,onClick:()=>f(l?`discard`:`confirm`),children:t(l?`agent.baiban.discardAndNew`:`workspace.new`)}),c&&(0,z.jsx)(u,{onClick:()=>f(`save`),children:t(`agent.baiban.saveAndNew`)})]})]})})}var _e={confirmSaved:`saved`,confirmEmpty:`empty`,syncFailed:`sync_failed`,unsaved:`unsaved`};function ve({asking:e,onAnswer:t}){let{t:n}=h(),r=b(e=>e.status===`ready`);if(!e)return null;if(e.purpose===`new`)return(0,z.jsx)(ge,{agent:`baiban`,state:_e[e.mode],hint:r?`credits.baiban.selectionDraftHint`:`credits.baiban.newDraftHint`,onAnswer:e=>t(e===`confirm`?`discard`:e)});let i=e.mode===`syncFailed`;return(0,z.jsx)(k,{open:!0,onOpenChange:e=>{e||t(`cancel`)},children:(0,z.jsxs)(E,{children:[(0,z.jsxs)(A,{children:[(0,z.jsx)(T,{children:n(i?`agent.baiban.syncFailed.title`:`workspace.continueEdit`)}),(0,z.jsx)(j,{children:n(i?`agent.baiban.syncFailed.open`:`agent.baiban.unsavedOpen`)})]}),(0,z.jsxs)(C,{className:`sm:flex-wrap`,children:[(0,z.jsx)(w,{children:n(`cancel`)}),(0,z.jsx)(u,{variant:i?`default`:`outline`,onClick:()=>t(`discard`),children:n(`agent.baiban.discardAndOpen`)}),!i&&(0,z.jsx)(u,{onClick:()=>t(`save`),children:n(`agent.baiban.saveAndOpen`)})]})]})})}function ye(){let[e,t]=(0,L.useState)(!1),[n,r]=(0,L.useState)(null),i=(0,L.useRef)(null),a=(0,L.useRef)(!1),o=(0,L.useRef)(!0);(0,L.useEffect)(()=>(o.current=!0,()=>{o.current=!1,i.current?.(`cancel`),i.current=null}),[]);let s=(0,L.useCallback)(e=>{i.current?.(e),i.current=null,r(null)},[]);return{run:(0,L.useCallback)(async(e,n)=>{if(a.current)return!1;let s=d.userId();a.current=!0,t(!0);try{let t=await fe(e);if(!o.current||t===`abort`||d.userId()!==s)return!1;if(!t)return e===`open`;let{mode:a,revision:c}=t,l=await new Promise(t=>{i.current=t,r({purpose:e,mode:a})});return d.userId()!==s||!await me({purpose:e,mode:a,revision:c},l,n)||d.userId()!==s?!1:e===`open`?o.current:c===void 0?!1:a===`confirmEmpty`?{revision:c,mode:`empty`}:{revision:c,mode:l===`save`||a===`confirmSaved`?`saved`:`discard`}}finally{a.current=!1,t(!1)}},[]),pending:e,dialog:(0,z.jsx)(ve,{asking:n,onAnswer:s})}}var be={report:c,capture:(e,t)=>n.capture(e,t)};function xe(e){return`aiReport.${t(e)}`}async function Se(e,t,n=be){n.capture(`ai_content_report_submitted`,{source:e.params.source,reason:t,...e.targetKind?{target_kind:e.targetKind}:{},...e.conversationType?{conversation_type:e.conversationType}:{}});try{return await n.report({...e.params,reason:t}),{ok:!0}}catch(e){return{ok:!1,messageKey:xe(e)}}}function Ce({target:e,trigger:t,inOverlay:n,align:r=`start`}){let{t:a}=h(),{isAuthenticated:o,requireLogin:s}=ne(),c=x(e=>e.deleteMessage),[l,u]=(0,L.useState)(!1),d=n?void 0:e.deletable,p=async t=>{if(!o){s(`sign_in`);return}let n=await Se(e,t);if(!n.ok){i.error(a(n.messageKey));return}d?u(!0):i.success(a(`aiReport.success`))};return(0,z.jsxs)(z.Fragment,{children:[(0,z.jsxs)(D,{children:[(0,z.jsx)(ae,{render:t}),(0,z.jsx)(te,{align:r,positionerClassName:n?`z-[110]`:void 0,className:`min-w-44`,children:(0,z.jsxs)(re,{children:[(0,z.jsx)(O,{children:a(`aiReport.title`)}),f.map(e=>(0,z.jsx)(ie,{onClick:()=>void p(e),children:a(`aiReport.${e}`)},e))]})})]}),d&&(0,z.jsx)(k,{open:l,onOpenChange:u,children:(0,z.jsxs)(E,{children:[(0,z.jsx)(A,{children:(0,z.jsx)(T,{children:a(`aiReport.deleteAsk`)})}),(0,z.jsxs)(C,{children:[(0,z.jsx)(w,{children:a(`aiReport.keep`)}),(0,z.jsx)(ee,{onClick:()=>void c(d.conversationId,d.msgId),children:a(`aiReport.delete`)})]})]})})]})}function we({className:e=`size-4`}){return(0,z.jsx)(F,{className:e})}function B({onClick:e,label:t,icon:n}){return(0,z.jsx)(`button`,{type:`button`,onClick:e,"aria-label":t,title:t,className:`flex size-8 items-center justify-center rounded-lg border border-border bg-surface-container-low/80 text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground`,children:(0,z.jsx)(n,{className:`size-4`})})}function Te({url:e,fill:t,showNavigation:n=!0}){let{t:r}=h(),i=(0,L.useRef)(null),a=e=>i.current?.contentWindow?.postMessage({type:`deck-nav`,dir:e},`*`),o=()=>{i.current?.requestFullscreen?.()?.catch(()=>void 0)},s=(0,z.jsx)(`iframe`,{ref:i,src:P(e),"data-clarity-mask":`true`,className:`h-full w-full`,sandbox:`allow-scripts allow-same-origin`,allowFullScreen:!0,title:r(`a11y.slidesPreview`)});return t?(0,z.jsxs)(`div`,{className:`flex h-full w-full flex-col items-center justify-center gap-2 overflow-auto p-4`,children:[(0,z.jsx)(`div`,{className:`aspect-video w-full max-w-[1280px] overflow-hidden rounded-xl border border-black/[0.06] bg-black shadow-sm dark:border-white/[0.08]`,children:s}),(0,z.jsxs)(`div`,{className:`flex w-full max-w-[1280px] items-center justify-end gap-1.5`,children:[n?(0,z.jsxs)(z.Fragment,{children:[(0,z.jsx)(B,{onClick:()=>a(`prev`),label:r(`agent.prevSlide`),icon:S}),(0,z.jsx)(B,{onClick:()=>a(`next`),label:r(`agent.nextSlide`),icon:N})]}):null,(0,z.jsx)(B,{onClick:o,label:r(`agent.fullscreen`),icon:I})]})]}):(0,z.jsx)(`div`,{className:`aspect-video w-full max-w-[480px] overflow-hidden rounded-2xl border border-black/[0.06] bg-black dark:border-white/[0.08]`,children:s})}function Ee(e){return e.hasRuntime||e.runtimeInjected?!1:!!(e.hasNestedCompositions||e.hasTimelines&&e.attempts>=5)}function V(e){return typeof e==`object`&&!!e}function De(e){return V(e)&&typeof e.getDuration==`function`}function Oe(e){return V(e)&&typeof e.duration==`function`&&typeof e.time==`function`&&typeof e.seek==`function`&&typeof e.play==`function`&&typeof e.pause==`function`}var ke=`https://cdn.jsdelivr.net/npm/@hyperframes/core@0.7.102/dist/hyperframe.runtime.iife.js`;function H(e){if(e===null)return null;let t=Number.parseInt(e,10);return Number.isFinite(t)&&t>0?t:null}function Ae(e){let t=e?.querySelector(`[data-composition-id][data-width][data-height]`)??e?.querySelector(`[data-width][data-height]`);if(!t)return null;let n=H(t.getAttribute(`data-width`)),r=H(t.getAttribute(`data-height`));return n!==null&&r!==null?{width:n,height:r}:null}var je=class{constructor(e,t){this._iframe=e,this._callbacks=t}_iframe;_callbacks;_interval=null;_runtimeInjected=!1;get runtimeInjected(){return this._runtimeInjected}start(){this.stop(),this._runtimeInjected=!1;let e=0;this._interval=setInterval(()=>{e++;try{let t=this._iframe.contentWindow;if(!t)return;let n=!!(t.__hf||t.__player);if(Ee({hasRuntime:n,hasTimelines:!!(t.__timelines&&Object.keys(t.__timelines).length>0),hasNestedCompositions:!!this._iframe.contentDocument?.querySelector(`[data-composition-src]`),runtimeInjected:this._runtimeInjected,attempts:e})){this._injectRuntime();return}if(this._runtimeInjected&&!n)return;let r=this._resolvePlaybackDurationAdapter(t);if(r&&r.getDuration()>0){this.stop();let e=Ae(this._iframe.contentDocument);this._callbacks.onReady({duration:r.getDuration(),adapter:r,compositionSize:e});return}}catch{}e>=40&&(this.stop(),this._callbacks.onError(`Composition timeline not found after 8s`))},200)}stop(){this._interval!==null&&(clearInterval(this._interval),this._interval=null)}resolveDirectTimelineAdapter(){try{let e=this._iframe.contentWindow;return e?this._resolveDirectTimelineAdapterFromWindow(e):null}catch{return null}}resolveDirectTimelineAdapterFromWindow(e){return this._resolveDirectTimelineAdapterFromWindow(e)}hasRuntimeBridge(e){return Reflect.get(e,`__hf`)!==void 0||V(Reflect.get(e,`__player`))}_injectRuntime(){this._runtimeInjected=!0;try{let e=this._iframe.contentDocument;if(!e)return;let t=e.createElement(`script`);t.src=ke,(e.head||e.documentElement).appendChild(t),this._callbacks.onRuntimeInjected?.()}catch{}}_resolveDirectTimelineAdapterFromWindow(e){if(this.hasRuntimeBridge(e))return null;let t=Reflect.get(e,`__timelines`);if(!V(t))return null;let n=Object.keys(t);if(n.length===0)return null;let r=this._iframe.contentDocument?.querySelector(`[data-composition-id]`)?.getAttribute(`data-composition-id`),i=t[r&&r in t?r:n[n.length-1]];return Oe(i)?i:null}_resolvePlaybackDurationAdapter(e){let t=Reflect.get(e,`__player`);if(De(t))return{kind:`runtime`,getDuration:()=>t.getDuration()};let n=this._resolveDirectTimelineAdapterFromWindow(e);return n?{kind:`direct-timeline`,timeline:n,getDuration:()=>n.duration()}:null}},Me=`
  :host {
    display: block;
    position: relative;
    overflow: hidden;
    background: #000;
    contain: layout style;
  }

  .hfp-container {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }


  .hfp-iframe {
    position: absolute;
    top: 50%;
    left: 50%;
    border: none;
    pointer-events: none;
  }

  /* Opt-in: an interactive composition (e.g. a live slideshow/app with playable
     media or controls) — let pointer events reach the iframe content. */
  :host([interactive]) .hfp-container,
  :host([interactive]) .hfp-iframe {
    pointer-events: auto;
  }

  .hfp-poster {
    position: absolute;
    inset: 0;
    object-fit: contain;
    z-index: 1;
    pointer-events: none;
  }

  .hfp-shader-loader {
    position: absolute;
    inset: 0;
    z-index: 20;
    display: grid;
    place-items: center;
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
    background: #030504;
    color: #f4f7fb;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
    transition: opacity 420ms ease-out, visibility 420ms ease-out;
  }

  .hfp-shader-loader.hfp-visible,
  .hfp-shader-loader.hfp-hiding {
    visibility: visible;
  }

  .hfp-shader-loader.hfp-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .hfp-shader-loader.hfp-hiding {
    opacity: 0;
    pointer-events: none;
  }

  .hfp-shader-loader-panel {
    display: grid;
    grid-template-rows: 86px 40px 26px 12px 44px;
    justify-items: center;
    align-items: center;
    gap: 8px;
    width: min(620px, 82%);
    text-align: center;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }

  .hfp-shader-loader-mark {
    width: 86px;
    height: 86px;
    display: grid;
    place-items: center;
    overflow: visible;
  }

  .hfp-shader-loader-mark svg {
    display: block;
    overflow: visible;
    filter: drop-shadow(0 0 5px rgba(79, 219, 94, 0.16));
    pointer-events: none;
  }

  .hfp-shader-loader-title {
    width: 100%;
    height: 40px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 26px;
    line-height: 40px;
    font-weight: 700;
    letter-spacing: 0;
  }

  .hfp-shader-loader-title-text {
    color: transparent;
    background: linear-gradient(
      90deg,
      rgba(244, 247, 251, 0.84) 0%,
      #ffffff 42%,
      #80efe4 52%,
      #ffffff 62%,
      rgba(244, 247, 251, 0.84) 100%
    );
    background-size: 220% 100%;
    -webkit-background-clip: text;
    background-clip: text;
    animation: hfp-shader-loader-sheen 1.9s linear infinite;
  }

  .hfp-shader-loader-detail {
    width: 100%;
    height: 26px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: rgba(244, 247, 251, 0.62);
    font-size: 15px;
    line-height: 26px;
    font-weight: 500;
  }

  .hfp-shader-loader-track {
    width: min(360px, 100%);
    height: 8px;
    overflow: hidden;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
  }

  .hfp-shader-loader-fill {
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, #06e3fa, #4fdb5e);
    transform: scaleX(0);
    transform-origin: left center;
    transition: transform 160ms ease;
  }

  .hfp-shader-loader-progress {
    width: min(420px, 100%);
    height: 44px;
    display: grid;
    grid-template-rows: repeat(2, 22px);
    color: rgba(244, 247, 251, 0.48);
    font: 600 13px/22px "IBM Plex Mono", "SF Mono", "Fira Code", "Courier New", monospace;
    font-variant-numeric: tabular-nums;
  }

  .hfp-shader-loader-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 74px;
    align-items: center;
    column-gap: 20px;
    width: 100%;
    white-space: nowrap;
  }

  .hfp-shader-loader-label {
    min-width: 0;
    overflow: hidden;
    text-align: left;
    text-overflow: ellipsis;
  }

  .hfp-shader-loader-value {
    text-align: right;
  }

  @keyframes hfp-shader-loader-sheen {
    from {
      background-position: 140% 0;
    }
    to {
      background-position: -140% 0;
    }
  }

  /* ── Theming via CSS custom properties ──
   *
   * Override from outside the shadow DOM:
   *   hyperframes-player {
   *     --hfp-controls-bg: linear-gradient(transparent, rgba(0,0,0,0.9));
   *     --hfp-accent: #ff6b6b;
   *     --hfp-font: "Inter", sans-serif;
   *   }
   */

  .hfp-controls {
    position: absolute;
    bottom: 0;
    left: 0;
    right: 0;
    display: flex;
    align-items: center;
    gap: var(--hfp-controls-gap, 12px);
    padding: var(--hfp-controls-padding, 8px 16px);
    background: var(--hfp-controls-bg, linear-gradient(transparent, rgba(0, 0, 0, 0.7)));
    color: var(--hfp-color, #fff);
    font-family: var(--hfp-font, system-ui, -apple-system, sans-serif);
    font-size: var(--hfp-font-size, 13px);
    z-index: 10;
    pointer-events: auto;
    opacity: 1;
    transition: opacity 0.3s ease;
    user-select: none;
  }

  .hfp-controls.hfp-hidden {
    opacity: 0;
    pointer-events: none;
  }

  .hfp-play-btn {
    position: relative;
    background: none;
    border: none;
    color: var(--hfp-color, #fff);
    cursor: pointer;
    padding: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    z-index: 10;
  }

  .hfp-play-btn:hover {
    opacity: 0.8;
  }

  /* Stacked play/pause glyphs that crossfade-morph on toggle (rotate + scale). */
  .hfp-play-btn .hfp-ico {
    position: absolute;
    display: flex;
    align-items: center;
    justify-content: center;
    transition:
      opacity 200ms ease,
      transform 220ms cubic-bezier(0.4, 0, 0.2, 1);
  }
  .hfp-play-btn .hfp-ico-play {
    opacity: 1;
    transform: rotate(0) scale(1);
  }
  .hfp-play-btn .hfp-ico-pause {
    opacity: 0;
    transform: rotate(-90deg) scale(0.4);
  }
  .hfp-play-btn.hfp-playing .hfp-ico-play {
    opacity: 0;
    transform: rotate(90deg) scale(0.4);
  }
  .hfp-play-btn.hfp-playing .hfp-ico-pause {
    opacity: 1;
    transform: rotate(0) scale(1);
  }
  @media (prefers-reduced-motion: reduce) {
    .hfp-play-btn .hfp-ico {
      transition-duration: 0ms;
      transform: none;
    }
  }

  .hfp-play-btn svg,
  .hfp-play-btn svg * {
    pointer-events: none;
  }

  .hfp-scrubber {
    flex: 1;
    min-width: 0;
    height: var(--hfp-scrubber-height, 4px);
    background: var(--hfp-scrubber-bg, rgba(255, 255, 255, 0.3));
    border-radius: var(--hfp-scrubber-radius, 2px);
    cursor: pointer;
    position: relative;
    overflow: hidden;
  }

  .hfp-scrubber:hover {
    height: var(--hfp-scrubber-height-hover, 6px);
  }

  .hfp-progress {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    background: var(--hfp-accent, #fff);
    pointer-events: none;
  }

  .hfp-time {
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    opacity: 0.9;
  }

  .hfp-speed-wrap {
    position: relative;
    flex-shrink: 0;
  }

  .hfp-speed-btn {
    background: var(--hfp-speed-btn-bg, rgba(255, 255, 255, 0.15));
    border: none;
    border-radius: var(--hfp-speed-btn-radius, 4px);
    color: var(--hfp-color, #fff);
    cursor: pointer;
    font-family: var(--hfp-font, system-ui, -apple-system, sans-serif);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    font-weight: 600;
    padding: 4px 8px;
    min-width: 40px;
    text-align: center;
    transition: background 0.15s ease;
  }

  .hfp-speed-btn:hover {
    background: var(--hfp-speed-btn-bg-hover, rgba(255, 255, 255, 0.3));
  }

  .hfp-speed-menu {
    position: absolute;
    bottom: calc(100% + 8px);
    right: 0;
    background: var(--hfp-menu-bg, rgba(20, 20, 20, 0.95));
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid var(--hfp-menu-border, rgba(255, 255, 255, 0.1));
    border-radius: var(--hfp-menu-radius, 8px);
    padding: 4px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 80px;
    opacity: 0;
    visibility: hidden;
    transform: translateY(4px);
    transition: opacity 0.15s ease, transform 0.15s ease, visibility 0.15s;
    box-shadow: var(--hfp-menu-shadow, 0 8px 24px rgba(0, 0, 0, 0.4));
  }

  .hfp-speed-menu.hfp-open {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
  }

  .hfp-speed-option {
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--hfp-menu-color, rgba(255, 255, 255, 0.7));
    cursor: pointer;
    font-family: var(--hfp-font, system-ui, -apple-system, sans-serif);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    padding: 6px 12px;
    text-align: left;
    transition: background 0.1s ease, color 0.1s ease;
    white-space: nowrap;
  }

  .hfp-speed-option:hover {
    background: var(--hfp-menu-hover-bg, rgba(255, 255, 255, 0.1));
    color: var(--hfp-color, #fff);
  }

  .hfp-speed-option.hfp-active {
    color: var(--hfp-accent, #fff);
    font-weight: 600;
  }

  .hfp-volume-wrap {
    position: relative;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 0;
  }

  .hfp-mute-btn {
    background: none;
    border: none;
    color: var(--hfp-color, #fff);
    cursor: pointer;
    padding: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    flex-shrink: 0;
  }

  .hfp-mute-btn:hover {
    opacity: 0.8;
  }

  .hfp-mute-btn svg,
  .hfp-mute-btn svg * {
    pointer-events: none;
  }

  .hfp-volume-slider-wrap {
    width: 0;
    overflow: hidden;
    transition: width 0.2s ease;
    display: flex;
    align-items: center;
  }

  .hfp-volume-wrap:hover .hfp-volume-slider-wrap {
    width: 64px;
  }

  .hfp-volume-slider {
    width: 56px;
    height: var(--hfp-scrubber-height, 4px);
    background: var(--hfp-scrubber-bg, rgba(255, 255, 255, 0.3));
    border-radius: var(--hfp-scrubber-radius, 2px);
    cursor: pointer;
    position: relative;
    overflow: hidden;
    margin-left: 4px;
    margin-right: 4px;
  }

  .hfp-volume-fill {
    position: absolute;
    top: 0;
    left: 0;
    height: 100%;
    background: var(--hfp-accent, #fff);
    pointer-events: none;
  }
`,Ne=`<svg width="24" height="24" viewBox="46 21 54 56" fill="currentColor"><path d="M87.5129 57.5141L56.9696 73.5433C52.8371 75.7098 48.7046 73.2553 49.6688 69.2104L58.9483 30.1391C59.9125 26.0942 65.2097 23.6397 68.3154 25.8062L91.2447 41.8354C96.4668 45.4796 94.4631 53.8699 87.5129 57.5141Z"/></svg>`,Pe=`<svg width="24" height="24" viewBox="0 0 18 18" fill="currentColor"><rect x="3" y="2" width="4" height="14"/><rect x="11" y="2" width="4" height="14"/></svg>`,Fe=`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/><path d="M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>`,Ie=`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>`,Le=`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z" opacity="0.3"/><line x1="18" y1="7" x2="14" y2="17" stroke="currentColor" stroke-width="2"/></svg>`,Re=[.25,.5,1,1.5,2,4];function U(e){return`${e}x`}function ze(e){if(!Number.isFinite(e)||e<0)return`0:00`;let t=Math.floor(e);return`${Math.floor(t/60)}:${(t%60).toString().padStart(2,`0`)}`}function Be(e,t,n={}){let r=n.speedPresets??Re,i=document.createElement(`div`);i.className=`hfp-controls`,i.addEventListener(`click`,e=>{e.stopPropagation()});let a=document.createElement(`button`);a.className=`hfp-play-btn`,a.type=`button`,a.innerHTML=`<span class="hfp-ico hfp-ico-play">${Ne}</span><span class="hfp-ico hfp-ico-pause">${Pe}</span>`,a.setAttribute(`aria-label`,`Play`);let o=document.createElement(`div`);o.className=`hfp-scrubber`;let s=document.createElement(`div`);s.className=`hfp-progress`,s.style.width=`0%`,o.appendChild(s);let c=document.createElement(`span`);c.className=`hfp-time`,c.textContent=`0:00 / 0:00`;let l=document.createElement(`div`);l.className=`hfp-speed-wrap`;let u=document.createElement(`button`);u.className=`hfp-speed-btn`,u.type=`button`,u.textContent=`1x`,u.setAttribute(`aria-label`,`Playback speed`);let d=document.createElement(`div`);d.className=`hfp-speed-menu`,d.setAttribute(`role`,`menu`);for(let e of r){let t=document.createElement(`button`);t.className=`hfp-speed-option`,t.type=`button`,t.setAttribute(`role`,`menuitem`),t.dataset.speed=String(e),t.textContent=U(e),e===1&&t.classList.add(`hfp-active`),d.appendChild(t)}l.appendChild(d),l.appendChild(u);let f=document.createElement(`div`);f.className=`hfp-volume-wrap`;let p=document.createElement(`button`);p.className=`hfp-mute-btn`,p.type=`button`,p.innerHTML=Fe,p.setAttribute(`aria-label`,`Mute`);let m=document.createElement(`div`);m.className=`hfp-volume-slider-wrap`;let h=document.createElement(`div`);h.className=`hfp-volume-slider`,h.setAttribute(`role`,`slider`),h.setAttribute(`aria-label`,`Volume`),h.setAttribute(`aria-valuemin`,`0`),h.setAttribute(`aria-valuemax`,`100`),h.setAttribute(`aria-valuenow`,`100`),h.tabIndex=0;let g=document.createElement(`div`);g.className=`hfp-volume-fill`,g.style.width=`100%`,h.appendChild(g),m.appendChild(h),f.appendChild(m),f.appendChild(p),n.audioLocked&&(f.style.display=`none`),i.appendChild(a),i.appendChild(o),i.appendChild(c),i.appendChild(f),i.appendChild(l),e.appendChild(i);let _=!1,v=!1,y=1,b=null,x=r.indexOf(1);x===-1&&(x=0);let S=(e,t)=>e?Le:t===0||t<.5?Ie:Fe;a.addEventListener(`click`,e=>{e.stopPropagation(),_?t.onPause():t.onPlay()}),p.addEventListener(`click`,e=>{e.stopPropagation(),t.onMuteToggle()});let C=!1,w=e=>{let n=h.getBoundingClientRect(),r=Math.max(0,Math.min(1,(e-n.left)/n.width));y=r,g.style.width=`${r*100}%`,h.setAttribute(`aria-valuenow`,String(Math.round(r*100))),v&&r>0&&t.onMuteToggle(),p.innerHTML=S(v,r),t.onVolumeChange(r)};h.addEventListener(`mousedown`,e=>{e.stopPropagation(),C=!0,w(e.clientX)});let ee=e=>{C&&w(e.clientX)},te=()=>{C=!1};document.addEventListener(`mousemove`,ee),document.addEventListener(`mouseup`,te),h.addEventListener(`touchstart`,e=>{C=!0;let t=e.touches[0];t&&w(t.clientX)},{passive:!0});let ne=e=>{if(C){let t=e.touches[0];t&&w(t.clientX)}},re=()=>{C=!1};document.addEventListener(`touchmove`,ne,{passive:!0}),document.addEventListener(`touchend`,re);let ie=.05;h.addEventListener(`keydown`,e=>{let n=y;if(e.key===`ArrowRight`||e.key===`ArrowUp`)n=Math.min(1,y+ie);else if(e.key===`ArrowLeft`||e.key===`ArrowDown`)n=Math.max(0,y-ie);else return;e.preventDefault(),e.stopPropagation(),y=n,g.style.width=`${n*100}%`,h.setAttribute(`aria-valuenow`,String(Math.round(n*100))),v&&n>0&&t.onMuteToggle(),p.innerHTML=S(v,n),t.onVolumeChange(n)});let T=e=>{for(let t of d.querySelectorAll(`.hfp-speed-option`))t.classList.toggle(`hfp-active`,t.dataset.speed===String(e))};u.addEventListener(`click`,e=>{e.stopPropagation();let t=d.classList.toggle(`hfp-open`);u.setAttribute(`aria-expanded`,String(t))}),d.addEventListener(`click`,e=>{e.stopPropagation();let n=e.target.closest(`.hfp-speed-option`);if(!n)return;let i=parseFloat(n.dataset.speed);x=r.indexOf(i),u.textContent=U(i),T(i),d.classList.remove(`hfp-open`),u.setAttribute(`aria-expanded`,`false`),t.onSpeedChange(i)});let E=()=>{d.classList.remove(`hfp-open`),u.setAttribute(`aria-expanded`,`false`)};document.addEventListener(`click`,E);let D=e=>{let n=o.getBoundingClientRect(),r=Math.max(0,Math.min(1,(e-n.left)/n.width));t.onSeek(r)},O=!1;o.addEventListener(`mousedown`,e=>{e.stopPropagation(),O=!0,t.onScrubStart?.(),D(e.clientX)});let k=e=>{O&&D(e.clientX)},ae=()=>{O&&(O=!1,t.onScrubEnd?.())};document.addEventListener(`mousemove`,k),document.addEventListener(`mouseup`,ae),o.addEventListener(`touchstart`,e=>{O=!0,t.onScrubStart?.();let n=e.touches[0];n&&D(n.clientX)},{passive:!0});let A=e=>{if(O){let t=e.touches[0];t&&D(t.clientX)}},j=()=>{O&&(O=!1,t.onScrubEnd?.())};document.addEventListener(`touchmove`,A,{passive:!0}),document.addEventListener(`touchend`,j);let M=()=>{b&&clearTimeout(b),b=setTimeout(()=>{_&&i.classList.add(`hfp-hidden`)},3e3)},N=e instanceof ShadowRoot?e.host:e,P=()=>{i.classList.remove(`hfp-hidden`),M()},F=()=>{_&&i.classList.add(`hfp-hidden`)};return N.addEventListener(`mousemove`,P),N.addEventListener(`mouseleave`,F),{updateTime(e,t){let n=t>0?Math.min(e,t):e,r=t>0?n/t*100:0;s.style.width=`${r}%`,c.textContent=`${ze(n)} / ${ze(t)}`},updatePlaying(e){_=e,a.classList.toggle(`hfp-playing`,e),a.setAttribute(`aria-label`,e?`Pause`:`Play`),e?M():i.classList.remove(`hfp-hidden`)},updateSpeed(e){let t=r.indexOf(e);t!==-1&&(x=t),u.textContent=U(e),T(e)},updateMuted(e){v=e,p.innerHTML=S(e,y),p.setAttribute(`aria-label`,e?`Unmute`:`Mute`)},updateVolume(e){y=e,g.style.width=`${e*100}%`,h.setAttribute(`aria-valuenow`,String(Math.round(e*100))),p.innerHTML=S(v,e)},setVolumeControlsHidden(e){f.style.display=e?`none`:``},show(){i.style.display=``},hide(){i.style.display=`none`},destroy(){document.removeEventListener(`mousemove`,k),document.removeEventListener(`mouseup`,ae),document.removeEventListener(`touchmove`,A),document.removeEventListener(`touchend`,j),document.removeEventListener(`mousemove`,ee),document.removeEventListener(`mouseup`,te),document.removeEventListener(`touchmove`,ne),document.removeEventListener(`touchend`,re),document.removeEventListener(`click`,E),N.removeEventListener(`mousemove`,P),N.removeEventListener(`mouseleave`,F),b&&clearTimeout(b),i.remove()}}}function Ve(e,t,n,r,i,a=!1){let o=r?r.split(`,`).map(Number).filter(e=>!isNaN(e)&&e>0):void 0,s=Be(e,i,{...o?{speedPresets:o}:{},audioLocked:a});return s.updateMuted(t),s.updateVolume(n),s}function He(e,t,n){return t?(n||(n=document.createElement(`img`),n.className=`hfp-poster`,e.appendChild(n)),n.src=t,n):(n?.remove(),null)}function Ue(e){return e.composedPath().some(e=>e instanceof HTMLElement&&e.classList.contains(`hfp-controls`))}var W=null;function We(e,t){if(typeof CSSStyleSheet<`u`)try{W||(W=new CSSStyleSheet,W.replaceSync(t)),e.adoptedStyleSheets=[W];return}catch{}let n=document.createElement(`style`);n.textContent=t,e.appendChild(n)}function Ge(){let e=document.createElement(`div`);e.className=`hfp-container`;let t=document.createElement(`iframe`);return t.className=`hfp-iframe`,t.sandbox.add(`allow-scripts`,`allow-same-origin`),t.allow=`autoplay; fullscreen`,t.referrerPolicy=`no-referrer`,t.title=`HyperFrames Composition`,e.appendChild(t),{container:e,iframe:t}}function Ke(e,t,n,r){let i=e.offsetWidth,a=e.offsetHeight;if(i===0||a===0)return!1;let o=Math.min(i/n,a/r);return t.style.width=`${n}px`,t.style.height=`${r}px`,t.style.transform=`translate(-50%, -50%) scale(${o})`,!0}var qe=class{constructor(e){this._callbacks=e}_callbacks;_raf=null;_lastUpdateMs=0;start(e,t,n,r){this.stop();let i=()=>{if(r()){this._raf=null;return}let t;try{t=e.time()}catch{this._raf=null;return}let a=n();a>0&&(t=Math.min(t,a));let o=a>0&&t>=a,s=performance.now();if((s-this._lastUpdateMs>100||o)&&(this._lastUpdateMs=s,this._callbacks.onTimeUpdate(t,a)),o){if(this._callbacks.getLoop()){this._callbacks.restart();return}try{e.pause()}catch{}this._callbacks.onPaused(),this._raf=null;return}this._raf=requestAnimationFrame(i)};this._raf=requestAnimationFrame(i)}stop(){this._raf!==null&&(cancelAnimationFrame(this._raf),this._raf=null)}get isRunning(){return this._raf!==null}};function Je(e){let t=Array.from(e.querySelectorAll(`[data-composition-id]`));if(t.length===0)return e.body?[e.body]:[];let n=[];for(let e of t)Xe(e)||n.push(e);return Ye(e),n}function Ye(e){let t=e.body;if(!t||typeof console>`u`||typeof console.warn!=`function`)return;let n=t.querySelectorAll(`audio[data-start], video[data-start]`);if(n.length===0)return;let r=[];for(let e of n)e.closest(`[data-composition-id]`)||r.push(e);r.length!==0&&console.warn(`[hyperframes-player] selectMediaObserverTargets: composition hosts are present, but ${r.length} body-level timed media element(s) sit outside every [data-composition-id] subtree and will not be observed. Move them inside a composition host or the parent-frame proxy will never adopt them.`,r)}function Xe(e){let t=e.parentElement;for(;t;){if(t.hasAttribute(`data-composition-id`))return!0;t=t.parentElement}return!1}function G(e){let t=e.ownerDocument?.defaultView;return t&&e instanceof t.Element?!0:e instanceof Element}function K(e){if(!G(e)||e.tagName!==`AUDIO`&&e.tagName!==`VIDEO`)return!1;let t=e.ownerDocument?.defaultView;return t&&e instanceof t.HTMLMediaElement?!0:e instanceof HTMLMediaElement}var q=Object.freeze({start:`data-start`,duration:`data-duration`,trackIndex:`data-track-index`,derivedEnd:`data-end`,legacyTrack:`data-layer`});Object.freeze([q.start,q.duration,q.trackIndex]),Object.freeze([q.derivedEnd]),Object.freeze([q.derivedEnd,q.legacyTrack]);function J(e){if(e==null||e.trim()===``)return null;let t=Number(e);return Number.isFinite(t)?t:null}var Ze=/^[A-Za-z0-9_.:-]+$/;function Qe(e,t){let n=e.charCodeAt(t);return n>=48&&n<=57}function $e(e,t){let n=t;for(;n>=0&&Qe(e,n);)n--;return n}function et(e,t){let n=t;for(;n>=0&&(e[n]??``).trim()===``;)n--;return n}function tt(e){let t=e.length-1;if(!Qe(e,t))return null;let n=$e(e,t);return e[n]===`.`&&(n=$e(e,n-1)),n+1}function nt(e){let t=tt(e);if(t==null)return null;let n=et(e,t-1),r=e[n];if(r!==`+`&&r!==`-`)return null;let i=e.slice(0,n).trim();if(!Ze.test(i))return null;let a=Number(e.slice(t));return Number.isFinite(a)?{refId:i,operator:r,magnitude:a}:null}function rt(e){let t=(e??``).trim();if(!t)return null;let n=J(t);if(n!=null)return{kind:`absolute`,value:n};if(Ze.test(t))return{kind:`reference`,refId:t,offset:0};let r=nt(t);return r?{kind:`reference`,refId:r.refId,offset:r.operator===`-`?-r.magnitude:r.magnitude}:null}function Y(e,t,n,r){e.push({code:t,attribute:n,value:r})}function it(e,t,n,r){if(t==null||t.trim()===``)return n.defaultStart===void 0?0:n.defaultStart;if(!e)return Y(r,`invalid-start`,q.start,t),null;if(e.kind===`absolute`)return Math.max(0,e.value);let i=n.resolveReferenceEnd?.(e.refId);return i==null||!Number.isFinite(i)?(Y(r,`unresolved-start-reference`,q.start,t),null):Math.max(0,i+e.offset)}var at=1e-9;function ot(e,t){return Math.abs(e-t)<=at}function st(e,t,n){let r=J(e);if(r==null){Y(n,`deprecated-end`,q.derivedEnd,e),Y(n,`invalid-end`,q.derivedEnd,e);return}if(t==null){Y(n,`deprecated-end`,q.derivedEnd,e);return}ot(r,t)||(Y(n,`deprecated-end`,q.derivedEnd,e),Y(n,`conflicting-end`,q.derivedEnd,e))}function ct(e,t,n){let r=J(e);return r==null||r<0?(Y(n,`invalid-duration`,q.duration,e),{duration:null,end:null,durationSource:`invalid`}):{duration:r,end:t==null?null:t+r,durationSource:`duration`}}function lt(e,t,n){Y(n,`deprecated-end`,q.derivedEnd,e);let r=J(e);return r==null?(Y(n,`invalid-end`,q.derivedEnd,e),{duration:null,end:null,durationSource:`invalid`}):t==null?{duration:null,end:r,durationSource:`legacy-end`}:r<t?(Y(n,`end-before-start`,q.derivedEnd,e),{duration:null,end:null,durationSource:`invalid`}):{duration:r-t,end:r,durationSource:`legacy-end`}}function ut(e,t,n){let r=e.getAttribute(q.duration),i=e.getAttribute(q.derivedEnd);if(r==null)return i==null?{duration:null,end:null,durationSource:`missing`}:lt(i,t,n);let a=ct(r,t,n);return i!=null&&st(i,a.end,n),a}function dt(e,t,n,r){let i=J(e);return i==null||!Number.isInteger(i)?(Y(r,`invalid-track-index`,t,e),{trackIndex:0,trackSource:`invalid`}):{trackIndex:i,trackSource:n}}function ft(e,t){let n=e.getAttribute(q.trackIndex),r=e.getAttribute(q.legacyTrack);if(n==null&&r==null)return{trackIndex:0,trackSource:`default`};if(n==null&&r!=null)return Y(t,`deprecated-layer`,q.legacyTrack,r),dt(r,q.legacyTrack,`legacy-layer`,t);let i=dt(n??``,q.trackIndex,`track-index`,t);if(r==null)return i;Y(t,`deprecated-layer`,q.legacyTrack,r);let a=J(r);return a!=null&&a!==i.trackIndex&&Y(t,`conflicting-layer`,q.legacyTrack,r),i}function pt(e,t={}){let n=[],r=e.getAttribute(q.start),i=rt(r),a=it(i,r,t,n),o=ut(e,a,n),s=ft(e,n);return{startExpression:i,start:a,...o,...s,diagnostics:n}}var mt=.05,ht=2,gt=class{_entries=[];_mediaObserver;_playbackErrorPosted=!1;_audioOwner=`runtime`;_urlAudioEntry=null;_urlAudioSrc=null;_dispatchEvent;_getMuted;_getVolume;_getPlaybackRate;_getCurrentTime;_isPaused;constructor(e){this._dispatchEvent=e.dispatchEvent,this._getMuted=e.getMuted,this._getVolume=e.getVolume,this._getPlaybackRate=e.getPlaybackRate,this._getCurrentTime=e.getCurrentTime,this._isPaused=e.isPaused}get audioOwner(){return this._audioOwner}get entries(){return this._entries}resetForIframeLoad(){this._playbackErrorPosted=!1;let e=this._audioOwner===`parent`;this._audioOwner=`runtime`,this.pauseAll(),this.teardownObserver(),e&&this._dispatchEvent(new CustomEvent(`audioownershipchange`,{detail:{owner:`runtime`,reason:`iframe-reload`}}))}destroy(){this.teardownObserver();for(let e of this._entries)e.el.pause(),e.el.src=``;this._entries=[],this._urlAudioEntry=null,this._urlAudioSrc=null,this._audioOwner=`runtime`,this._playbackErrorPosted=!1}updateMuted(e){for(let t of this._entries)t.el.muted=e}updateVolume(e){for(let t of this._entries)t.el.volume=e}updatePlaybackRate(e){for(let t of this._entries)t.el.playbackRate=e}_playEntry(e){e.el.src&&e.el.play().catch(e=>this._reportPlaybackError(e))}_playEntryIfActive(e){this._refreshEntryBounds(e);let t=this._getCurrentTime()-e.start;t<0||t>=e.duration||this._playEntry(e)}_refreshEntryBounds(e){if(!e.source?.isConnected)return;let t=pt(e.source);e.start=t.start??0,e.duration=t.duration!=null&&t.duration>0?t.duration:1/0}_gateEntryPlayback(e,t){return t<0||t>=e.duration?(e.el.paused||e.el.pause(),e.driftSamples=0,!1):(this._audioOwner===`parent`&&!this._isPaused()&&e.el.paused&&this._playEntry(e),!0)}playAll(){for(let e of this._entries)this._playEntryIfActive(e)}pauseAll(){for(let e of this._entries)e.el.pause()}stopAdoptedMedia(){for(let e of this._entries)e.source&&e.el.pause()}seekAll(e){for(let t of this._entries){this._refreshEntryBounds(t);let n=e-t.start;n>=0&&n<t.duration&&(t.el.currentTime=n)}}scrubAll(e){for(let t of this._entries){this._refreshEntryBounds(t);let n=e-t.start;n>=0&&n<t.duration?(t.el.currentTime=n,this._playEntry(t)):t.el.paused||t.el.pause()}}mirrorTime(e,t){let n=t?.force===!0;for(let t of this._entries){this._refreshEntryBounds(t);let r=e-t.start;this._gateEntryPlayback(t,r)&&(Math.abs(t.el.currentTime-r)>mt?(t.driftSamples+=1,(n||t.driftSamples>=ht)&&(t.el.currentTime=r,t.driftSamples=0)):t.driftSamples=0)}}promoteToParentProxy(e,t){if(this._audioOwner===`parent`)return;if(this._audioOwner=`parent`,e)for(let t of e.querySelectorAll(`video, audio`))K(t)&&(t.muted=!0);let n=this._getCurrentTime();t?t(n,{force:!0}):this.mirrorTime(n,{force:!0}),this._isPaused()||this.playAll(),this._dispatchEvent(new CustomEvent(`audioownershipchange`,{detail:{owner:`parent`,reason:`autoplay-blocked`}}))}setupFromIframe(e){let t=e.querySelectorAll(`audio[data-start], video[data-start]`);for(let e of t)K(e)&&this._adoptIframeMedia(e);this._observeDynamicMedia(e)}setupFromUrl(e){if(this._urlAudioSrc===e&&this._urlAudioEntry)return;this.teardownUrlAudio();let t=this._createEntry(e,`audio`,0,1/0);this._urlAudioEntry=t,this._urlAudioSrc=t?e:null,t&&this._audioOwner===`parent`&&!this._isPaused()&&(this.mirrorTime(this._getCurrentTime(),{force:!0}),this.playAll())}teardownUrlAudio(){let e=this._urlAudioEntry;if(this._urlAudioEntry=null,this._urlAudioSrc=null,!e)return;e.el.pause(),e.el.src=``;let t=this._entries.indexOf(e);t!==-1&&this._entries.splice(t,1)}teardownObserver(){this._mediaObserver?.disconnect(),this._mediaObserver=void 0}_reportPlaybackError(e){this._playbackErrorPosted||(this._playbackErrorPosted=!0,this._dispatchEvent(new CustomEvent(`playbackerror`,{detail:{source:`parent-proxy`,error:e}})))}_createEntry(e,t,n,r,i){if(this._entries.some(t=>t.el.src===e))return null;let a=t===`video`?document.createElement(`video`):new Audio;a.preload=`auto`,a.src=e,a.load(),a.muted=this._getMuted(),a.volume=this._getVolume();let o=this._getPlaybackRate();o!==1&&(a.playbackRate=o);let s={el:a,start:n,duration:r,driftSamples:0,source:i};return this._entries.push(s),s}_resolveIframeMediaSrc(e){let t=e.getAttribute(`src`)||e.querySelector(`source`)?.getAttribute(`src`);return t?new URL(t,e.ownerDocument.baseURI).href:null}_adoptIframeMedia(e){if(e.preload===`metadata`||e.preload===`none`)return;let t=this._resolveIframeMediaSrc(e);if(!t)return;let n=pt(e),r=n.start??0,i=n.duration??1/0,a=e.tagName===`VIDEO`?`video`:`audio`,o=this._createEntry(t,a,r,i,e);o&&this._audioOwner===`parent`&&(this.mirrorTime(this._getCurrentTime(),{force:!0}),this._isPaused()||this._playEntryIfActive(o))}_detachIframeMedia(e){let t=this._resolveIframeMediaSrc(e);if(!t)return;let n=this._entries.findIndex(e=>e.el.src===t);if(n===-1)return;let r=this._entries[n];r.el.pause(),r.el.src=``,this._entries.splice(n,1)}_observeDynamicMedia(e){if(this.teardownObserver(),typeof MutationObserver>`u`||!e.body)return;let t=new MutationObserver(e=>{for(let t of e){if(t.type===`attributes`&&t.attributeName===`preload`){let e=t.target;K(e)&&e.matches(`audio[data-start], video[data-start]`)&&e.preload===`auto`&&this._adoptIframeMedia(e);continue}for(let e of t.addedNodes){if(!G(e))continue;let t=[];K(e)&&e.matches(`audio[data-start], video[data-start]`)&&t.push(e);let n=e.querySelectorAll(`audio[data-start], video[data-start]`);for(let e of n)K(e)&&t.push(e);for(let e of t)this._adoptIframeMedia(e)}for(let e of t.removedNodes){if(!G(e))continue;let t=[];K(e)&&e.matches(`audio[data-start], video[data-start]`)&&t.push(e);let n=e.querySelectorAll(`audio[data-start], video[data-start]`);for(let e of n)K(e)&&t.push(e);for(let e of t)this._detachIframeMedia(e)}}}),n={childList:!0,subtree:!0,attributes:!0,attributeFilter:[`preload`]},r=Je(e);for(let e of r)t.observe(e,n);this._mediaObserver=t}};function _t(e,t,n,r){let i=(e.frame??0)/t,a=n.duration>0?Math.min(i,n.duration):i,o=!n.paused,s=!e.isPlaying,c=n.duration>0&&a>=n.duration&&(o||e.isPlaying);if(c&&r.getLoop())return r.media.audioOwner===`parent`&&r.media.pauseAll(),r.seek(0),r.play(),{...n,currentTime:a,paused:!1};let l={...n,currentTime:a,paused:s};r.media.audioOwner===`parent`&&(o&&s?r.media.pauseAll():!o&&!s&&r.media.playAll(),r.media.mirrorTime(a));let u=performance.now(),d=s!==n.paused;return(u-n.lastUpdateMs>100||d)&&(l.lastUpdateMs=u,r.updateControlsTime(a,n.duration),r.updateControlsPlaying(!s),r.dispatchEvent(new CustomEvent(`timeupdate`,{detail:{currentTime:a}}))),c&&(r.media.audioOwner===`parent`&&r.media.pauseAll(),l.paused=!0,r.updateControlsPlaying(!1),r.dispatchEvent(new Event(`ended`))),l}var vt=[`seconds-time`,`rational-fps`,`seek-keep-playing`,`composition-manifest-v1`];function yt(e,t){let n=Math.abs(e),r=Math.abs(t);for(;r!==0;){let e=n%r;n=r,r=e}return n||1}function bt(e){let t=Number.isFinite(e)&&e>0?e:30,n=Number.isInteger(t)?1:1e6,r=Math.round(t*n),i=yt(r,n);return{numerator:r/i,denominator:n/i}}function xt(e){if(typeof e!=`object`||!e)return null;let t=e;return!Number.isFinite(t.numerator)||!Number.isFinite(t.denominator)||(t.numerator??0)<=0||(t.denominator??0)<=0?null:Number(t.numerator)/Number(t.denominator)}function St(e){return{protocolVersion:1,capabilities:vt,fps:bt(e)}}function Ct(e){return Array.isArray(e)&&e.every(e=>typeof e==`string`)}function wt(e,t=30){if(typeof e!=`object`||!e)return{status:`legacy`,fps:t};let n=e;if(n.protocolVersion===void 0)return{status:`legacy`,fps:t};if(n.protocolVersion!==1)return{status:`unsupported`,code:`unsupported_protocol_version`,receivedVersion:n.protocolVersion};let r=xt(n.fps);return r===null||!Ct(n.capabilities)?{status:`unsupported`,code:`invalid_protocol_metadata`,receivedVersion:n.protocolVersion}:{status:`supported`,fps:r,metadata:n}}function Tt(e){return Array.isArray(e)?e.filter(e=>typeof e==`object`&&!!e&&typeof e.id==`string`&&typeof e.start==`number`&&typeof e.duration==`number`):[]}function Et(e,t,n){if(e.source!==t)return;let r=e.data;if(!r||r.source!==`hf-preview`)return;let i=wt(r);if(i.status===`unsupported`){n.dispatchEvent(new CustomEvent(`runtimeprotocolerror`,{detail:{code:i.code,receivedVersion:i.receivedVersion}}));return}if(n.setRuntimeFps?.(i.fps),r.type===`shader-transition-state`){let e=r.state&&typeof r.state==`object`?r.state:{};n.shaderLoader.update(e,n.getShaderLoadingMode()),n.dispatchEvent(new CustomEvent(`shadertransitionstate`,{detail:{compositionId:r.compositionId,state:e}}));return}if(r.type===`ready`){n.onRuntimeReady();return}if(r.type===`state`){n.setPlaybackState(_t({frame:r.frame??0,isPlaying:!!r.isPlaying},i.fps,n.getPlaybackState(),n));return}if(r.type===`media-autoplay-blocked`){if(n.shouldPromoteMediaAutoplayFallback?.()===!1)return;let e=null;try{e=n.getIframeDoc()}catch{}n.media.promoteToParentProxy(e,(e,t)=>n.media.mirrorTime(e,t)),n.sendControl(`set-media-output-muted`,{muted:!0});return}if(r.type===`timeline`&&r.durationInFrames>0){let e=Number(r.durationSeconds),t=Number(r.durationInFrames),a=Number.isFinite(e)&&e>0?e:t/i.fps;if(Number.isFinite(a)&&a>0){let e=n.getPlaybackState();n.setPlaybackState({...e,duration:a}),n.updateControlsTime(e.currentTime,a),n.onRuntimeTimelineReady(a)}Number.isFinite(r.compositionWidth)&&r.compositionWidth>0&&Number.isFinite(r.compositionHeight)&&r.compositionHeight>0&&n.setCompositionSize(r.compositionWidth,r.compositionHeight),n.setScenes(Tt(r.scenes));return}r.type===`stage-size`&&Number.isFinite(r.width)&&r.width>0&&Number.isFinite(r.height)&&r.height>0&&n.setCompositionSize(r.width,r.height)}var X=`shader-capture-scale`,Z=`shader-loading`,Dt=`__hf_shader_capture_scale`,Ot=`__hf_shader_loading`,Q=[`Preparing scene transitions`,`Sampling outgoing scene motion`,`Sampling incoming scene motion`,`Caching transition frames`,`Finalizing transition preview`];function kt(e){if(e===null)return null;let t=Number(e);return!Number.isFinite(t)||t<=0?null:String(Math.min(1,Math.max(.25,t)))}function At(e){if(e===null||e.trim()===``)return`composition`;let t=e.trim().toLowerCase();return t===`none`||t===`false`||t===`0`||t===`off`?`none`:t===`player`||t===`true`||t===`1`||t===`on`?`player`:`composition`}function jt(e,t){return e.filter(e=>e!==``&&e.split(`=`)[0]!==t)}function Mt(e,t,n){let r=e.indexOf(`#`),i=r>=0?e.slice(0,r):e,a=r>=0?e.slice(r):``,o=i.indexOf(`?`),s=o>=0?i.slice(0,o):i,c=jt((o>=0?i.slice(o+1):``).split(`&`),Dt);c=jt(c,Ot),t!==null&&c.push(`${Dt}=${encodeURIComponent(t)}`),n!==`composition`&&c.push(`${Ot}=${encodeURIComponent(n)}`);let l=c.join(`&`);return`${s}${l?`?${l}`:``}${a}`}function Nt(e,t,n){if(t===null&&n===`composition`)return e;let r=[];t!==null&&r.push(`window.__HF_SHADER_CAPTURE_SCALE=${JSON.stringify(t)};`),n!==`composition`&&r.push(`window.__HF_SHADER_LOADING=${JSON.stringify(n)};`);let i=`<script data-hyperframes-player-shader-options>${r.join(``)}<\/script>`;return/<head\b[^>]*>/i.test(e)?e.replace(/<head\b[^>]*>/i,e=>`${e}${i}`):/<html\b[^>]*>/i.test(e)?e.replace(/<html\b[^>]*>/i,e=>`${e}${i}`):`${i}${e}`}function $(e){return At(e.getAttribute(Z))}function Pt(e){return Number(kt(e.getAttribute(X))??`1`)}function Ft(e,t){return Mt(t,kt(e.getAttribute(X)),$(e))}function It(e,t){return Nt(t,kt(e.getAttribute(X)),$(e))}function Lt(){let e=document.createElement(`div`);e.className=`hfp-shader-loader`,e.setAttribute(`role`,`status`),e.setAttribute(`aria-live`,`polite`),e.setAttribute(`aria-label`,`Preparing scene transitions`),e.setAttribute(`data-hyperframes-ignore`,``),e.draggable=!1;let t=e=>{e.preventDefault(),e.stopPropagation()};for(let n of[`selectstart`,`dragstart`,`pointerdown`,`mousedown`,`click`,`dblclick`,`contextmenu`,`touchstart`])e.addEventListener(n,t,{capture:!0});let n=document.createElement(`div`);n.className=`hfp-shader-loader-panel`,n.draggable=!1;let r=document.createElement(`div`);r.className=`hfp-shader-loader-mark`,r.draggable=!1,r.innerHTML=[`<svg width="78" height="78" viewBox="0 0 100 100" fill="none" aria-hidden="true" draggable="false">`,`<path d="M10.1851 57.8021L33.1145 73.8313C36.2202 75.9978 41.5173 73.5433 42.4816 69.4984L51.7611 30.4271C52.7253 26.3822 48.5802 23.9277 44.4602 26.0942L13.917 42.1235C6.96677 45.7676 4.97564 54.1579 10.1851 57.8021Z" fill="url(#hfp-shader-loader-grad-left)"/>`,`<path d="M87.5129 57.5141L56.9696 73.5433C52.8371 75.7098 48.7046 73.2553 49.6688 69.2104L58.9483 30.1391C59.9125 26.0942 65.2097 23.6397 68.3154 25.8062L91.2447 41.8354C96.4668 45.4796 94.4631 53.8699 87.5129 57.5141Z" fill="url(#hfp-shader-loader-grad-right)"/>`,`<defs>`,`<linearGradient id="hfp-shader-loader-grad-left" x1="48.5676" y1="25" x2="44.7804" y2="71.9384" gradientUnits="userSpaceOnUse">`,`<stop stop-color="#06E3FA"/>`,`<stop offset="1" stop-color="#4FDB5E"/>`,`</linearGradient>`,`<linearGradient id="hfp-shader-loader-grad-right" x1="54.8282" y1="73.8392" x2="72.0989" y2="32.8932" gradientUnits="userSpaceOnUse">`,`<stop stop-color="#06E3FA"/>`,`<stop offset="1" stop-color="#4FDB5E"/>`,`</linearGradient>`,`</defs>`,`</svg>`].join(``);let i=document.createElement(`div`);i.className=`hfp-shader-loader-title`;let a=document.createElement(`span`);a.className=`hfp-shader-loader-title-text`,a.textContent=Q[0]||`Preparing scene transitions`,i.appendChild(a);let o=document.createElement(`div`);o.className=`hfp-shader-loader-detail`,o.textContent=`Rendering animated scene samples for shader transitions.`;let s=document.createElement(`div`);s.className=`hfp-shader-loader-track`,s.setAttribute(`aria-hidden`,`true`);let c=document.createElement(`div`);c.className=`hfp-shader-loader-fill`,s.appendChild(c);let l=document.createElement(`div`);l.className=`hfp-shader-loader-progress`;let u=e=>{let t=document.createElement(`div`);t.className=`hfp-shader-loader-row`;let n=document.createElement(`span`);n.className=`hfp-shader-loader-label`,n.textContent=e;let r=document.createElement(`span`);return r.className=`hfp-shader-loader-value`,t.appendChild(n),t.appendChild(r),l.appendChild(t),{row:t,label:n,value:r}},d=u(`transition`),f=u(`transition frame`);return n.appendChild(r),n.appendChild(i),n.appendChild(o),n.appendChild(s),n.appendChild(l),e.appendChild(n),{root:e,fill:c,title:a,detail:o,transitionValue:d.value,frameLabel:f.label,frameValue:f.value,frameRow:f.row}}var Rt=420,zt=class{_el;_hideTimeout=null;constructor(e){this._el=e}show(){this._hideTimeout&&=(clearTimeout(this._hideTimeout),null),this._el.root.classList.remove(`hfp-hiding`),this._el.root.classList.add(`hfp-visible`)}hide(){if(this._el.root.classList.contains(`hfp-hiding`)){this._hideTimeout||this._scheduleCleanup();return}this._el.root.classList.contains(`hfp-visible`)&&(this._el.root.classList.add(`hfp-hiding`),this._el.root.classList.remove(`hfp-visible`),this._scheduleCleanup())}reset(){this._hideTimeout&&=(clearTimeout(this._hideTimeout),null),this._el.root.classList.remove(`hfp-visible`,`hfp-hiding`),this._el.fill.style.transform=`scaleX(0)`,this._el.transitionValue.textContent=``,this._el.frameValue.textContent=``,this._el.frameRow.style.visibility=`hidden`}update(e,t){if(t!==`player`){this.reset();return}if(e.ready||!e.loading){this.hide();return}let n=typeof e.progress==`number`&&Number.isFinite(e.progress)?e.progress:0,r=typeof e.total==`number`&&Number.isFinite(e.total)?e.total:0,i=r>0?Math.min(1,Math.max(0,n/r)):0,a=Math.min(Q.length-1,Math.floor(i*Q.length));this._el.title.textContent=Q[a]||`Preparing scene transitions`,this._el.detail.textContent=e.phase===`cached`?`Loading cached transition frames before playback.`:e.phase===`finalizing`?`Uploading transition textures for smooth playback.`:`Rendering animated scene samples for shader transitions.`,this._el.fill.style.transform=`scaleX(${i})`,this._el.transitionValue.textContent=e.currentTransition!==void 0&&e.transitionTotal!==void 0?`${e.currentTransition}/${e.transitionTotal}`:r>0?`${n}/${r}`:``;let o=e.transitionFrame!==void 0&&e.transitionFrames!==void 0?`${e.transitionFrame}/${e.transitionFrames}`:``;this._el.frameLabel.textContent=e.phase===`cached`?`cached transition frames`:e.phase===`finalizing`?`finalizing transition frames`:`rendering transition frames`,this._el.frameValue.textContent=o,this._el.frameRow.style.visibility=o?`visible`:`hidden`,this._el.root.setAttribute(`aria-valuenow`,String(Math.round(i*100))),this.show()}get hideTimeout(){return this._hideTimeout}destroy(){this._hideTimeout&&=(clearTimeout(this._hideTimeout),null)}_scheduleCleanup(){this._hideTimeout&&clearTimeout(this._hideTimeout),this._hideTimeout=setTimeout(()=>{this._el.root.classList.remove(`hfp-hiding`),this._hideTimeout=null},Rt)}},Bt=.1,Vt=5;function Ht(e){return!Number.isFinite(e)||e<=0?1:Math.max(Bt,Math.min(Vt,e))}var Ut=class extends HTMLElement{static get observedAttributes(){return[`src`,`srcdoc`,`width`,`height`,`controls`,`muted`,`audio-locked`,`volume`,`poster`,`playback-rate`,`audio-src`,X,Z]}shadow;container;iframe;posterEl=null;controlsApi=null;resizeObserver;shaderLoader;probe;_ready=!1;_currentTime=0;_duration=0;_paused=!0;_scrubbing=!1;_lastUpdateMs=0;_volume=1;_compositionWidth=1920;_compositionHeight=1080;_rescaleWarned=!1;_directTimelineAdapter=null;_directTimelineClock;_parentTickRaf=null;_media;_scenes=[];_runtimeFps=30;constructor(){super(),this.shadow=this.attachShadow({mode:`open`}),We(this.shadow,Me),{container:this.container,iframe:this.iframe}=Ge(),this.shadow.appendChild(this.container);let e=Lt();this.shadow.appendChild(e.root),this.shaderLoader=new zt(e),this._media=new gt({dispatchEvent:e=>this.dispatchEvent(e),getMuted:()=>this.muted,getVolume:()=>this._volume,getPlaybackRate:()=>this.playbackRate,getCurrentTime:()=>this._currentTime,isPaused:()=>this._paused}),this._directTimelineClock=new qe({onTimeUpdate:(e,t)=>{this._currentTime=e,this.controlsApi?.updateTime(e,t),this.dispatchEvent(new CustomEvent(`timeupdate`,{detail:{currentTime:e}}))},getLoop:()=>this.loop,restart:()=>{this.seek(0),this.play()},onPaused:()=>{this._media.audioOwner===`parent`&&this._media.pauseAll(),this._paused=!0,this.controlsApi?.updatePlaying(!1),this.dispatchEvent(new Event(`ended`))},onEnded:()=>this.loop}),this.probe=new je(this.iframe,{onReady:e=>this._onProbeReady(e),onError:e=>this.dispatchEvent(new CustomEvent(`error`,{detail:{message:e}}))}),this.addEventListener(`click`,e=>{Ue(e)||(this._paused?this.play():this.pause())}),this.resizeObserver=new ResizeObserver(()=>this._rescale()),this._onMessage=this._onMessage.bind(this),this._onIframeLoad=this._onIframeLoad.bind(this)}connectedCallback(){this.resizeObserver.observe(this),window.addEventListener(`message`,this._onMessage),this.iframe.addEventListener(`load`,this._onIframeLoad),this.hasAttribute(`controls`)&&this._setupControls(),this.hasAttribute(`poster`)&&(this.posterEl=He(this.shadow,this.getAttribute(`poster`),this.posterEl)),this.hasAttribute(`audio-src`)&&this._media.setupFromUrl(this.getAttribute(`audio-src`)),this.hasAttribute(`srcdoc`)&&(this.iframe.srcdoc=It(this,this.getAttribute(`srcdoc`))),this.hasAttribute(`src`)&&(this.iframe.src=Ft(this,this.getAttribute(`src`))),!this.hasAttribute(`audio-locked`)&&this._isLockedHostEnvironment()&&this._applyAudioLock(!0)}disconnectedCallback(){this._sendControl(`pause`),this._stopIframeMedia(),this.resizeObserver.disconnect(),window.removeEventListener(`message`,this._onMessage),this.iframe.removeEventListener(`load`,this._onIframeLoad),this.probe.stop(),this._directTimelineClock.stop(),this._stopParentTickClock(),this._directTimelineAdapter=null,this.shaderLoader.destroy(),this._media.destroy(),this.controlsApi?.destroy(),this.controlsApi=null,this._paused=!0,this._ready=!1}attributeChangedCallback(e,t,n){switch(e){case`src`:n&&(this._ready=!1,this.iframe.src=Ft(this,n));break;case`srcdoc`:this._ready=!1,n===null?this.iframe.removeAttribute(`srcdoc`):this.iframe.srcdoc=It(this,n);break;case`width`:this._compositionWidth=H(n)??1920,this._rescale();break;case`height`:this._compositionHeight=H(n)??1080,this._rescale();break;case`controls`:n===null?(this.controlsApi?.destroy(),this.controlsApi=null):this._setupControls();break;case`poster`:this.posterEl=He(this.shadow,n,this.posterEl);break;case`playback-rate`:{let e=Ht(parseFloat(n||`1`));this._media.updatePlaybackRate(e),this._sendControl(`set-playback-rate`,{playbackRate:e}),this._directTimelineAdapter?.timeScale?.(e),this.controlsApi?.updateSpeed(e),this.dispatchEvent(new Event(`ratechange`));break}case`muted`:this._handleMutedChange(n);break;case`audio-locked`:this._applyAudioLock(n!==null);break;case`volume`:{let e=Math.max(0,Math.min(1,parseFloat(n||`1`)));this._volume=e,this._media.updateVolume(e),this._sendControl(`set-volume`,{volume:e}),this.controlsApi?.updateVolume(e),this.dispatchEvent(new Event(`volumechange`));break}case`audio-src`:n?this._media.setupFromUrl(n):this._media.teardownUrlAudio();break;case X:case Z:this._reloadShaderOptions();break}}get iframeElement(){return this.iframe}get scenes(){return this._scenes}play(){this.posterEl?.remove(),this.posterEl=null,this._duration>0&&this._currentTime>=this._duration&&this.seek(0),this._paused=!1;let e=this._tryDirectTimelinePlay();e||(this._sendControl(`play`),this._ready&&!this._directTimelineAdapter&&this._startParentTickClock()),this._media.audioOwner===`parent`&&this._media.playAll(),this.controlsApi?.updatePlaying(!0),this.dispatchEvent(new Event(`play`)),e&&this._directTimelineAdapter&&this._directTimelineClock.start(this._directTimelineAdapter,()=>this._currentTime,()=>this._duration,()=>this._paused)}pause(){this._tryDirectTimelinePause()||this._sendControl(`pause`),this._directTimelineClock.stop(),this._stopParentTickClock(),this._media.audioOwner===`parent`&&this._media.pauseAll(),this._paused=!0,this.controlsApi?.updatePlaying(!1),this.dispatchEvent(new Event(`pause`))}stopMedia(){this._sendControl(`stop-media`),this._stopIframeMedia(),this._media.stopAdoptedMedia()}seek(e){!this._trySyncSeek(e)&&!this._tryDirectTimelineSeek(e)&&this._sendControl(`seek`,{timeSeconds:e,frame:Math.round(e*this._runtimeFps)}),this._directTimelineClock.stop(),this._stopParentTickClock(),this._currentTime=e,this._media.audioOwner===`parent`&&(this._scrubbing?this._media.scrubAll(e):(this._media.pauseAll(),this._media.seekAll(e))),this._paused=!0,this.controlsApi?.updatePlaying(!1),this.controlsApi?.updateTime(this._currentTime,this._duration)}setColorGrading(e,t){this._sendControl(`set-color-grading`,{target:e,grading:t})}clearColorGrading(e){this._sendControl(`set-color-grading`,{target:e,grading:null})}setColorGradingCompare(e,t){this._sendControl(`set-color-grading-compare`,{target:e,compare:t})}clearColorGradingCompare(e){this._sendControl(`set-color-grading-compare`,{target:e,compare:{enabled:!1}})}get currentTime(){return this._currentTime}set currentTime(e){this.seek(e)}get duration(){return this._duration}get paused(){return this._paused}get ready(){return this._ready}get playbackRate(){return Ht(parseFloat(this.getAttribute(`playback-rate`)||`1`))}set playbackRate(e){this.setAttribute(`playback-rate`,String(Ht(e)))}get shaderCaptureScale(){return Pt(this)}set shaderCaptureScale(e){this.setAttribute(X,String(e))}get shaderLoading(){return $(this)}set shaderLoading(e){e===`composition`?this.removeAttribute(Z):this.setAttribute(Z,e)}get muted(){return this.hasAttribute(`muted`)}set muted(e){e?this.setAttribute(`muted`,``):this.removeAttribute(`muted`)}get audioLocked(){return this.hasAttribute(`audio-locked`)}set audioLocked(e){e?this.setAttribute(`audio-locked`,``):this.removeAttribute(`audio-locked`)}_isLockedHostEnvironment(){if(typeof navigator>`u`)return!1;let e=navigator.userAgent||``;return/\bClaude\/\d/.test(e)&&/\bElectron\b/.test(e)}_isAudioLocked(){return this.hasAttribute(`audio-locked`)||this._isLockedHostEnvironment()}_isSlideshowPlayer(){return this.closest(`hyperframes-slideshow`)!==null}_handleMutedChange(e){if(e===null&&this._isAudioLocked()){this.setAttribute(`muted`,``);return}this._media.updateMuted(e!==null),this._setIframeMediaMuted(e!==null),this._sendControl(`set-muted`,{muted:e!==null}),this.controlsApi?.updateMuted(e!==null),this.dispatchEvent(new Event(`volumechange`))}_applyAudioLock(e){e&&(this.muted=!0),this.controlsApi?.setVolumeControlsHidden(e)}get volume(){return this._volume}set volume(e){this.setAttribute(`volume`,String(Math.max(0,Math.min(1,e))))}get loop(){return this.hasAttribute(`loop`)}set loop(e){e?this.setAttribute(`loop`,``):this.removeAttribute(`loop`)}_sendControl(e,t={}){try{this.iframe.contentWindow?.postMessage({...t,source:`hf-parent`,type:`control`,action:e,...St(this._runtimeFps)},`*`)}catch{}}_getSameOriginIframeDocument(){try{return this.iframe.contentDocument}catch{return null}}_setIframeMediaMuted(e){let t=this._getSameOriginIframeDocument();if(t)for(let n of t.querySelectorAll(`video, audio`))K(n)&&(n.muted=e||n.defaultMuted)}_stopIframeMedia(){let e=this._getSameOriginIframeDocument();if(e)for(let t of e.querySelectorAll(`video, audio`))K(t)&&t.pause()}_replayBridgeState(){this._sendControl(`set-muted`,{muted:this.muted}),this._sendControl(`set-volume`,{volume:this._volume}),this._sendControl(`set-playback-rate`,{playbackRate:this.playbackRate}),this._sendControl(`set-native-media-sync-disabled`,{disabled:this._isSlideshowPlayer()}),this._sendControl(`set-web-audio-media-disabled`,{disabled:this._isSlideshowPlayer()})}_reloadShaderOptions(){if($(this)!==`player`&&this.shaderLoader.reset(),this.hasAttribute(`srcdoc`)){this.iframe.srcdoc=It(this,this.getAttribute(`srcdoc`)||``);return}this.hasAttribute(`src`)&&(this.iframe.src=Ft(this,this.getAttribute(`src`)||``))}_trySyncSeek(e){try{let t=this.iframe.contentWindow?.__player;return typeof t?.seek==`function`?(t.seek.call(t,e),!0):!1}catch{return!1}}_withDirectTimeline(e){let t=this._directTimelineAdapter||this.probe.resolveDirectTimelineAdapter();if(!t)return!1;try{return e(t),this._directTimelineAdapter=t,!0}catch{return!1}}_tryDirectTimelineSeek(e){return this._withDirectTimeline(t=>{t.seek(e,!1),t.pause()})}_tryDirectTimelinePlay(){return this._withDirectTimeline(e=>{e.play()})}_tryDirectTimelinePause(){return this._withDirectTimeline(e=>{e.pause()})}_startParentTickClock(){this._stopParentTickClock();let e=()=>{if(this._paused){this._parentTickRaf=null;return}this._sendControl(`tick`),this._parentTickRaf=requestAnimationFrame(e)};this._parentTickRaf=requestAnimationFrame(e)}_stopParentTickClock(){this._parentTickRaf!==null&&(cancelAnimationFrame(this._parentTickRaf),this._parentTickRaf=null)}_onMessage(e){Et(e,this.iframe.contentWindow,{getPlaybackState:()=>({currentTime:this._currentTime,duration:this._duration,paused:this._paused,lastUpdateMs:this._lastUpdateMs}),setPlaybackState:({currentTime:e,duration:t,paused:n,lastUpdateMs:r})=>{this._currentTime=e,this._duration=t,this._paused=n,this._lastUpdateMs=r},getShaderLoadingMode:()=>$(this),shaderLoader:this.shaderLoader,setCompositionSize:(e,t)=>{this._compositionWidth=e,this._compositionHeight=t,this._rescale()},sendControl:(e,t)=>this._sendControl(e,t),getIframeDoc:()=>this.iframe.contentDocument,onRuntimeReady:()=>this._replayBridgeState(),onRuntimeTimelineReady:e=>this._onRuntimeTimelineReady(e),setRuntimeFps:e=>{this._runtimeFps=e},shouldPromoteMediaAutoplayFallback:()=>!this._isSlideshowPlayer(),setScenes:e=>{this._scenes=e,this.dispatchEvent(new CustomEvent(`scenes`,{detail:{scenes:e}}))},updateControlsTime:(e,t)=>this.controlsApi?.updateTime(e,t),updateControlsPlaying:e=>this.controlsApi?.updatePlaying(e),dispatchEvent:e=>this.dispatchEvent(e),seek:e=>this.seek(e),play:()=>this.play(),getLoop:()=>this.loop,media:this._media})}_onRuntimeTimelineReady(e){if(this._ready)return;this.probe.stop(),this._duration=e,this._directTimelineAdapter=null,this._ready=!0,this.controlsApi?.updateTime(this._currentTime,e),this.dispatchEvent(new CustomEvent(`ready`,{detail:{duration:e}})),this._rescale();let t=this._getSameOriginIframeDocument();t&&this._media.setupFromIframe(t),this._replayBridgeState(),this._setIframeMediaMuted(this.muted),this.hasAttribute(`autoplay`)&&this.play()}_onProbeReady({duration:e,adapter:t,compositionSize:n}){this._duration=e,this._directTimelineAdapter=t.kind===`direct-timeline`?t.timeline:null,this._ready=!0,this.controlsApi?.updateTime(0,e),this.dispatchEvent(new CustomEvent(`ready`,{detail:{duration:e}})),n&&(this._compositionWidth=n.width,this._compositionHeight=n.height,this._rescale());try{let e=this.iframe.contentDocument;e&&this._media.setupFromIframe(e)}catch{}this._setIframeMediaMuted(this.muted),this.hasAttribute(`autoplay`)&&this.play()}_rescale(){!Ke(this,this.iframe,this._compositionWidth,this._compositionHeight)&&this._ready&&!this._rescaleWarned&&(this._rescaleWarned=!0,console.warn(`[hyperframes-player] rescale no-op after ready — zero-size player element`,{src:this.getAttribute(`src`),offsetWidth:this.offsetWidth,offsetHeight:this.offsetHeight,compositionWidth:this._compositionWidth,compositionHeight:this._compositionHeight}))}_onIframeLoad(){this._ready=!1,this._directTimelineAdapter=null,this._directTimelineClock.stop(),this._stopParentTickClock(),this.shaderLoader.reset(),this._media.resetForIframeLoad(),this.probe.start()}_setupControls(){this.controlsApi||=Ve(this.shadow,this.muted,this._volume,this.getAttribute(`speed-presets`),{onPlay:()=>this.play(),onPause:()=>this.pause(),onSeek:e=>this.seek(e*this._duration),onScrubStart:()=>{this._scrubbing=!0},onScrubEnd:()=>{this._scrubbing=!1,this.seek(this._currentTime)},onSpeedChange:e=>{this.playbackRate=e},onMuteToggle:()=>{this.muted=!this.muted},onVolumeChange:e=>{this.volume=e}},this._isAudioLocked())}get _audioOwner(){return this._media.audioOwner}get _parentMedia(){return this._media.entries}_mirrorParentMediaTime(e,t){this._media.mirrorTime(e,t)}_promoteToParentProxy(){let e=null;try{e=this.iframe.contentDocument}catch{}this._media.promoteToParentProxy(e,(e,t)=>this._mirrorParentMediaTime(e,t)),this._sendControl(`set-media-output-muted`,{muted:!0})}_observeDynamicMedia(e){this._media.setupFromIframe(e)}};customElements.get(`hyperframes-player`)||customElements.define(`hyperframes-player`,Ut);var Wt=12e3;function Gt({url:e}){let{t}=h(),n=(0,L.useRef)(null),[r,i]=(0,L.useState)(0),a=P(e,r),[o,s]=(0,L.useState)(`loading`);return(0,L.useEffect)(()=>{if(o!==`loading`)return;let e=setTimeout(()=>s(`error`),Wt);return()=>clearTimeout(e)},[o]),(0,L.useEffect)(()=>{let e=n.current?.querySelector(`hyperframes-player`);if(!e)return;let t=()=>s(`ready`),r=()=>s(`error`);return e.addEventListener(`ready`,t),e.addEventListener(`error`,r),()=>{e.removeEventListener(`ready`,t),e.removeEventListener(`error`,r)}},[r,a]),(0,z.jsxs)(`div`,{ref:n,className:`relative h-full w-full`,children:[a&&(0,L.createElement)(`hyperframes-player`,{key:r,src:a,"data-clarity-mask":`true`,autoplay:!0,loop:!0,muted:!0,class:`block h-full w-full`}),o===`loading`?(0,z.jsx)(`div`,{className:`pointer-events-none absolute inset-0 flex items-center justify-center bg-black`,children:(0,z.jsx)(p,{className:`size-6 animate-spin text-white/80`})}):null,o===`error`?(0,z.jsxs)(`div`,{className:`absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black px-6`,children:[(0,z.jsx)(`span`,{className:`text-sm text-white/90`,children:t(`loadFailed`)}),(0,z.jsx)(`button`,{type:`button`,onClick:()=>{s(`loading`),i(e=>e+1)},className:`rounded-md border border-white/40 px-4 py-2 text-sm text-white transition-colors hover:bg-white/10`,children:t(`retry`)})]}):null]})}function Kt({url:e,fill:t}){let{t:n}=h(),r=(0,L.useRef)(null);return t?(0,z.jsxs)(`div`,{className:`flex h-full w-full flex-col items-center justify-center gap-2 overflow-auto p-4`,children:[(0,z.jsx)(`div`,{ref:r,className:`aspect-video w-full max-w-[1280px] overflow-hidden rounded-xl border border-black/[0.06] bg-black shadow-sm dark:border-white/[0.08]`,children:(0,z.jsx)(Gt,{url:e},e)}),(0,z.jsx)(`div`,{className:`flex w-full max-w-[1280px] justify-end`,children:(0,z.jsx)(`button`,{type:`button`,onClick:()=>r.current?.requestFullscreen?.()?.catch(()=>void 0),"aria-label":n(`agent.fullscreen`),title:n(`agent.fullscreen`),className:`flex size-8 items-center justify-center rounded-lg border border-border bg-surface-container-low/80 text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground`,children:(0,z.jsx)(I,{className:`size-4`})})})]}):(0,z.jsx)(`div`,{className:`aspect-video w-full max-w-[480px] overflow-hidden rounded-2xl border border-black/[0.06] bg-black dark:border-white/[0.08]`,children:(0,z.jsx)(Gt,{url:e},e)})}export{ye as a,ue as c,F as d,we as i,se as l,Te as n,ge as o,Ce as r,le as s,Kt as t,I as u};