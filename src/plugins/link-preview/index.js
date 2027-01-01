// @ts-check
import { collectDefinitionStyles } from '@shelamkoff/rector-model/plugins/shared/definitionStyles.js'
import { tryBeginTask } from '@shelamkoff/rector-model/plugins/shared/tryBeginTask.js'
import { reportWarning } from '@shelamkoff/rector-model/shared/invokeObserver.js'
/** @import { LinkPreviewData } from '@shelamkoff/rector-model/shared/blockDataTypes.js' */
/** @import { BlockPluginDefinition, BlockCapabilities, BlockInstanceContext, BlockInstance, BlockPluginRuntimeContext, DataTask } from '@shelamkoff/rector-model/plugin-kit/types' */

import { setSafeUrlAttribute } from '@shelamkoff/rector-model/plugin-kit/index.js'
import { acceptsTextPayload } from '@shelamkoff/rector-model/plugins/shared/textConversion.js'
import { getRichTextPlainText } from '@shelamkoff/rector-model/shared/richTextOperations.js'
import { linkPreviewDataSchema } from '@shelamkoff/rector-model/shared/blockSchemas/linkPreview.js'
import { LINK_PREVIEW_TEMPLATES } from '@shelamkoff/rector-model/shared/blockOptions.js'
import { sanitizeUrl } from '@shelamkoff/rector-model/shared/sanitize/sanitizeUrl.js'
import { setTrustedHtml } from '@shelamkoff/rector-model/shared/sanitize/sanitizeHtml.js'
import { TEMPLATE_ICONS } from './templateIcons.js'
import { MEDIA_ICON_SETTINGS, MEDIA_ICON_TRASH } from '@shelamkoff/rector-model/plugins/shared/mediaActionIcons.js'
import { bindSettingsDropdown } from '@shelamkoff/rector-model/plugins/shared/settingsDropdown.js'
import { retainControlFocus } from '@shelamkoff/rector-model/plugins/shared/retainControlFocus.js'

const editorStyles=new URL('./link-preview.css?no-inline', import.meta.url).href
const ICON='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6"/><path d="M11 6l.463-.536a5 5 0 0 1 7.071 7.072L18 13"/><path d="M13 18l-.397.534a5.068 5.068 0 0 1-7.127 0 4.972 4.972 0 0 1 0-7.071L6 11"/></svg>'

const SINGLE_URL = /^https?:\/\/\S+$/i
const META_FIELDS=Object.freeze(/** @type {const} */ (['title','description','image','favicon','domain']))

const TEMPLATE_LABELS=Object.freeze({
  horizontal:'Horizontal',
  compact:'Compact',
  'large-top':'Large top',
  minimal:'Minimal',
  twitter:'Twitter',
  notion:'Notion',
  split:'Split',
})

/**
 * Create an immutable Link Preview block definition with optional asynchronous metadata resolution.
 * @param {{fetchMeta?:(url:string,context:{signal:AbortSignal})=>Promise<{title?:string,description?:string,image?:string,favicon?:string,domain?:string}>,injectStyles?:boolean,css?:string}} [config]
 * @returns {BlockPluginDefinition<LinkPreviewData>}
 */
export function createLinkPreviewPlugin(config={}){
  if(!config||typeof config!=='object'||Array.isArray(config))throw new TypeError('Link Preview configuration must be an object')
  const snapshot=Object.freeze({...config})

  const capabilities=Object.freeze(/** @satisfies {BlockCapabilities<LinkPreviewData>} */ ({
    empty:Object.freeze(/** @satisfies {BlockCapabilities<LinkPreviewData>['empty']} */ ({isEmpty:data=>!data.url})),
    conversion:Object.freeze(/** @satisfies {BlockCapabilities<LinkPreviewData>['conversion']} */ ({
      selectionMode:'single',
      export:data=>({kind:'plain-text',data:{text:data.title||data.url}}),
      canImport:acceptsTextPayload,
      joinSelection(payloads, context) {
        const parts = payloads.map(part => conversionText(part, context.ownerDocument)).filter(text => text.trim())
        if (parts.length > 1) throw new TypeError('Link Preview conversion requires a single URL')
        return { kind: 'plain-text', data: { text: parts[0] ?? '' } }
      },
      import(payload,context){
        const text = conversionText(payload, context?.ownerDocument).trim()
        const url = SINGLE_URL.test(text) ? externalUrl(text) : ''
        // Declining canImport would replace the source block with an empty card.
        if (url !== text) {
          throw new TypeError('Link Preview conversion requires a valid HTTP or HTTPS URL')
        }
        return cardData(url)
      },
    })),
    settings:Object.freeze(/** @satisfies {import('@shelamkoff/rector-model/plugin-kit/types').SettingsActionCapability<LinkPreviewData> & {presentation: 'plugin'}} */ ({
      presentation:/** @type {'plugin'} */('plugin'),
      kind:/** @type {'actions'} */('actions'),
      actions(data){
        return LINK_PREVIEW_TEMPLATES.map(template=>Object.freeze({
          id:template,
          label:Object.freeze({key:'template.'+template,fallback:TEMPLATE_LABELS[template]??template}),
          active:data.template===template,
        }))
      },
      apply(data,actionId){
        const template=LINK_PREVIEW_TEMPLATES.find(option=>option===actionId)
        if(!template)throw new RangeError('Unknown link-preview template: '+actionId)
        return {...data,template}
      },
    })),
    paste:Object.freeze(/** @satisfies {BlockCapabilities<LinkPreviewData>['paste']} */ ({
      accepts(input){return input.kind==='text'&&SINGLE_URL.test(input.text)},
      resolve(input){
        if(input.kind!=='text')return null
        const url=externalUrl(input.text)
        if(!url)return null
        return {kind:/** @type {'block'} */('block'),data:cardData(url)}
      },
    })),
  }))

  return Object.freeze(/** @satisfies {BlockPluginDefinition<LinkPreviewData>} */ ({
    type:'linkPreview',
    label:Object.freeze({key:'title',fallback:'Link Preview'}),
    icon:ICON,
    styles: collectDefinitionStyles(snapshot, [editorStyles]),
    schema:linkPreviewDataSchema,
    capabilities,
    setup(runtimeContext){
      let destroyed=false
      return {
        create(initial,context){
          if(destroyed)throw new Error('Link Preview runtime is destroyed')
          return createPreviewBlock(initial,context,runtimeContext,snapshot,()=>destroyed)
        },
        destroy(){destroyed=true},
      }
    },
  }))
}

/** @param {import('@shelamkoff/rector-model/plugin-kit/types').ConversionPayload} payload
 * @param {Document} [ownerDocument]
 */
function conversionText(payload, ownerDocument) {
  if (!acceptsTextPayload(payload)) throw new TypeError('Link Preview can only import textual payloads')
  if (payload.kind === 'plain-text') return payload.data.text
  if (!ownerDocument) throw new TypeError('Link Preview rich-text conversion requires an owning document')
  return getRichTextPlainText(payload.data.text, undefined, ownerDocument, id => id)
}

/** @param {string} value */
function externalUrl(value){
  return sanitizeUrl(value,{policy:'external',allowRelative:false,fallback:''})
}

/** @param {string} url */
function cardData(url){
  return {...linkPreviewDataSchema.createDefault(),url,domain:host(url)}
}

/** @param {string} url */
function host(url){
  try{return url?new URL(url).hostname:''}catch{return ''}
}

/**
 * @param {Readonly<LinkPreviewData>} initial
 * @param {BlockInstanceContext<LinkPreviewData>} context
 * @param {BlockPluginRuntimeContext} runtimeContext
 * @param {NonNullable<Parameters<typeof createLinkPreviewPlugin>[0]>} snapshot
 * @param {()=>boolean} isDestroyed
 * @returns {BlockInstance<LinkPreviewData>}
 */
function createPreviewBlock(initial,context,runtimeContext,snapshot,isDestroyed){
  const document=context.ownerDocument
  let data={...initial}
  // A value may change away and back while a metadata request is
  // pending. Track projected field revisions, not just equality.
  const metaRevisions=Object.create(null)
  for(const key of META_FIELDS)metaRevisions[key]=0
  let readOnly=context.isReadOnly()
  let dead=false
  /** @type {DataTask<LinkPreviewData> | null} */
  let currentTask=null
  let generation=0
  /** @type {number | null} */
  let inputTimer=null
  /** @type {string | null} */
  let submittedValue=null
  let composing=false
  // The instance scope retires before its DOM listeners are removed.
  const canSubmitUrl=()=>!isDestroyed()&&!readOnly&&!dead&&!context.signal.aborted&&!context.isReadOnly()
  const {wrapper,input,closeSettings,render}=createPreviewView(context,runtimeContext,()=>readOnly,
    template=>withInputFocus(()=>context.updateData(current=>({...current,template}))),
    ()=>withInputFocus(clearCard),
  )
  /** @param {() => void} operation */
  function withInputFocus(operation){
    if(readOnly||dead)return
    retainControlFocus(wrapper,operation,undefined,()=>{
      if(canSubmitUrl())input.focus()
    })
  }
  const timerHost=document.defaultView??globalThis
  const clearInputTimer=()=>{
    if(inputTimer!==null)timerHost.clearTimeout(inputTimer)
    inputTimer=null
  }

  // Abort listeners can synchronously submit a new URL. Detach first,
  // then cancel at the point where it is safe for that listener to run.
  function detachRequest(){
    const task=currentTask
    currentTask=null
    ++generation
    return task
  }

  function cancelRequest(){
    const task=detachRequest()
    const current=generation
    task?.cancel()
    return current
  }

  function clearCard(){
    clearInputTimer()
    const retiredTask=detachRequest()
    try{
      closeSettings()
      context.updateData(()=>linkPreviewDataSchema.createDefault())
    }finally{retiredTask?.cancel()}
  }

  /** @param {Readonly<LinkPreviewData>} next @param {Readonly<LinkPreviewData>} [previous] */
  const project=(next,previous=data)=>{
    // A metadata request only owns the URL for which it started. When
    // the host replaces that URL or enters read-only mode, revoke the
    // request before any further callbacks can observe the projection.
    if(readOnly||next.url!==data.url){
      const predecessor=data
      const current=cancelRequest()
      if(dead||context.signal.aborted||data!==predecessor||generation!==current)return
    }
    // Native URL input can commit without reprojecting the source DOM.
    // Host edits of metadata or template must retain its live draft
    // and the original pending debounce deadline. A genuine remote
    // URL replacement or read-only transition invalidates both.
    const authoredUrl=externalUrl(input.value)
    // A blur may run before its queued submission. Keep the deadline
    // only for the address already accepted by the document.
    const focused=document.activeElement===input
    const retainDraft=!readOnly&&(
      (focused&&next.url===previous.url)||
      ((focused||inputTimer!==null)&&!!authoredUrl&&next.url===authoredUrl)
    )
    if(!retainDraft)clearInputTimer()
    for(const key of META_FIELDS){
      if(next[key]!==data[key])metaRevisions[key]++
    }
    data={...next}
    if(!retainDraft){input.value=data.url;submittedValue=input.value}
    render(data)
  }

  /** @param {string} url */
  const resolveMeta=async(url,{authorSubmission=false}={})=>{
    if(!snapshot.fetchMeta||!url||!canSubmitUrl())return
    const current=cancelRequest()
    if(generation!==current||!canSubmitUrl())return
    const task=tryBeginTask(context)
    if(!task)return
    currentTask=task
    const active=()=>!isDestroyed()&&!dead&&!readOnly&&!context.signal.aborted
      &&!task.signal.aborted&&current===generation&&currentTask===task
    try{
      // The data authority can be revoked synchronously even after
      // beginTask(). Both snapshot acquisition and external metadata
      // providers belong to the same finally/cancellation boundary.
      // Preserve newer host edits when the URL stays unchanged.
      const atRequest=context.getData()
      if(!active()||atRequest.url!==url)return
      const requestRevisions={...metaRevisions}
      /** @param {typeof META_FIELDS[number]} key @param {Readonly<LinkPreviewData>} record */
      const unchanged=(key,record)=>metaRevisions[key]===requestRevisions[key]&&record[key]===atRequest[key]
      const result=await snapshot.fetchMeta(url,{signal:task.signal})
      if(!active())return
      const meta=result&&typeof result==='object'?result:{}
      const latest=context.getData()
      if(!active()||latest.url!==url)return
      // Provider getters are application code. Capture eligible fields
      // once, before entering the document transaction, and stop if
      // that code retires the request or changes its ownership.
      /** @type {Record<string,string>} */
      const captured=Object.create(null)
      for(const key of META_FIELDS){
        if(!active())return
        if(!unchanged(key,latest))continue
        const value=meta[key]
        if(!active())return
        if(typeof value==='string')captured[key]=value
      }
      task.commit(previous=>{
        if(!active()||previous.url!==url)return previous
        const next={...previous}
        for(const key of META_FIELDS){
          if(!unchanged(key,previous))continue
          if(Object.hasOwn(captured,key))next[key]=captured[key]
          else if(key==='domain')next.domain=previous.domain||host(url)
        }
        return next
      },authorSubmission?{mergeWithPreviousField:'url'}:undefined)
    }catch(error){
      if (!task.signal.aborted) reportWarning('[LinkPreview] Metadata resolution failed', error)
    }finally{
      task.cancel()
      if(currentTask===task)currentTask=null
    }
  }

  // Native input may already have saved a new URL without repainting
  // this card. A subsequent partial draft must keep that saved value.
  const refreshAcceptedUrl=()=>{
    const accepted=context.getData()
    if(data.url!==accepted.url)project(accepted,accepted)
  }

  const commitUrl=()=>{
    if(composing||!canSubmitUrl())return
    clearInputTimer()
    const url=externalUrl(input.value)
    // Match read(): a partial URL remains a draft. Only an empty field clears the card.
    if(!url&&input.value.trim())return refreshAcceptedUrl()
    context.updateData(current=>{
      if(url&&url===current.url)return {...current,domain:current.domain||host(url)}
      return {...cardData(url),template:current.template}
    })
    if(!canSubmitUrl())return
    // Native input can already own the canonical URL. Its deferred
    // submission is then a no-op and has no update() projection.
    if(data.url!==url)refreshAcceptedUrl()
    if(data.url!==url||!canSubmitUrl())return
    submittedValue=input.value
    if(url)void resolveMeta(url,{authorSubmission:true})
  }

  input.addEventListener('compositionstart',()=>{
    composing=true
    clearInputTimer()
  },{signal:context.signal})
  input.addEventListener('compositionend',()=>{
    composing=false
    clearInputTimer()
    if(!readOnly&&!dead)inputTimer=timerHost.setTimeout(commitUrl,500)
  },{signal:context.signal})
  input.addEventListener('keydown',event=>{
    if(event.defaultPrevented||composing||event.isComposing||event.keyCode===229)return
    if(event.key==='Enter'){
      event.preventDefault()
      event.stopPropagation()
      commitUrl()
    }else if(!event.ctrlKey&&!event.metaKey){
      event.stopPropagation()
    }
  },{signal:context.signal})
  input.addEventListener('change',()=>{
    if(readOnly||dead||context.signal.aborted)return
    const value=input.value,current=generation
    if(value===submittedValue)return
    // Removing a focused control can deliver change during projection.
    // Wait for retirement, and keep an Enter/debounce submission live.
    queueMicrotask(()=>{
      if(dead||readOnly||context.signal.aborted||generation!==current
        ||input.isConnected===false||input.value!==value||submittedValue===value)return
      commitUrl()
    })
  },{signal:context.signal})
  input.addEventListener('input',event=>{
    clearInputTimer()
    if(readOnly||dead||composing||('isComposing' in event&&event.isComposing))return
    submittedValue=null
    inputTimer=timerHost.setTimeout(commitUrl,500)
  },{signal:context.signal})

  project(data)
  // Initial metadata enrichment belongs only to the URL seen at
  // creation. A user submit or host update before this microtask runs
  // must not restart a newer request or enrich obsolete data.
  const initialMetaUrl=data.url
  if(snapshot.fetchMeta&&!context.restoring&&initialMetaUrl&&!data.title&&!data.image&&!data.favicon){
    queueMicrotask(()=>{
      if(!canSubmitUrl()||currentTask
        ||data.url!==initialMetaUrl||data.title||data.image||data.favicon)return
      void resolveMeta(initialMetaUrl)
    })
  }

  return {
    element:wrapper,
    read:()=>{
      const url=externalUrl(input.value)
      if(!url&&input.value.trim())return {...context.getData()}
      return url===data.url?{...data}:{...cardData(url),template:data.template}
    },
    update(next,previous){if(!dead)project(next,previous)},
    editableFields:()=>Object.freeze([Object.freeze({key:'url',element:input,mode:/** @type {'plain-text'} */('plain-text')})]),
    setReadOnly(value){
      if(value){composing=false;closeSettings()}
      readOnly=value
      // Native URL input may have committed without updating this
      // instance while the browser input selection was preserved.
      project(context.getData())
    },
    focus(){if(!dead&&!readOnly)input.focus()},
    destroy(){dead=true;composing=false;clearInputTimer();closeSettings();currentTask?.cancel();currentTask=null},
  }
}

/**
 * @param {BlockInstanceContext<LinkPreviewData>} context
 * @param {BlockPluginRuntimeContext} runtimeContext
 * @param {()=>boolean} isReadOnly
 * @param {(value:NonNullable<LinkPreviewData['template']>)=>void} selectTemplate
 * @param {()=>void} clearCard
 */
function createPreviewView(context,runtimeContext,isReadOnly,selectTemplate,clearCard){
  const {ownerDocument:document,signal}=context
  /** @template {keyof HTMLElementTagNameMap} T @param {T} tag @param {string} [name] */
  function element(tag,name){
    const node=document.createElement(tag)
    if(name)node.className='oe-lp__'+name
    return node
  }
  /** @param {string} [name] */
  function icon(name){
    const img=element('img',name)
    img.alt=''
    return img
  }
  /** @param {string} name @param {string} svg */
  function action(name,svg){
    const button=element('button',name)
    button.type='button'
    setTrustedHtml(button,svg)
    button.addEventListener('mousedown',event=>event.preventDefault(),{signal})
    return button
  }

  const wrapper=document.createElement('div')
  wrapper.className='oe-lp'
  wrapper.contentEditable='false'
  wrapper.tabIndex=-1
  const input=element('input','url-input')
  input.type='text'
  input.setAttribute('data-oe-document-input','value')
  input.placeholder=runtimeContext.t('placeholder','Paste a link...')
  const urlBar=element('div','url-bar')
  const urlIcon=element('span','url-icon')
  const urlFavicon=icon()
  urlIcon.append(urlFavicon)
  urlBar.append(urlIcon,input)

  const card=element('a','card')
  card.target='_blank'
  card.rel='noopener noreferrer'
  const image=icon()
  const imageWrap=element('div','image')
  imageWrap.append(image)
  const body=element('div','content')
  const title=element('div','title')
  const description=element('div','desc')
  const domain=element('div','domain')
  const favicon=icon('favicon')
  const domainText=element('span')
  domain.append(favicon,domainText)
  const largeFavicon=icon('favicon-large')
  body.append(title,description,domain)
  card.append(largeFavicon,body,imageWrap)

  const actions=element('div','actions oe-plugin-controls')
  const dropdown=element('div','dropdown')
  const settings=action('action-btn oe-plugin-action',MEDIA_ICON_SETTINGS)
  settings.append(runtimeContext.t('settings','Settings'))
  const panel=element('div','dropdown-panel')
  panel.setAttribute('role','group')
  panel.setAttribute('aria-label',runtimeContext.t('template','Template'))
  const templateGrid=element('div','tpl-grid')
  const templateButtons=new Map()
  for(const template of LINK_PREVIEW_TEMPLATES){
    const button=action('tpl-btn oe-plugin-action',TEMPLATE_ICONS[template])
    button.title=runtimeContext.t('template.'+template,TEMPLATE_LABELS[template])
    button.setAttribute('aria-label',button.title)
    button.dataset.template=template
    button.addEventListener('click',()=>selectTemplate(template),{signal})
    templateButtons.set(template,button)
    templateGrid.append(button)
  }
  panel.append(templateGrid)
  dropdown.append(settings,panel)
  const remove=action('action-btn oe-plugin-action oe-lp__action-btn--danger oe-plugin-action--danger oe-action-btn--icon',MEDIA_ICON_TRASH)
  remove.title=runtimeContext.t('delete','Delete')
  remove.setAttribute('aria-label',remove.title)
  remove.addEventListener('click',clearCard,{signal})
  actions.append(dropdown,remove)
  wrapper.append(urlBar,card,actions)

  /** @param {Event} event */
  const onCardActivate=event=>{
    if(!isReadOnly())event.preventDefault()
  }
  card.addEventListener('click',onCardActivate,{signal})
  card.addEventListener('auxclick',onCardActivate,{signal})
  const closeSettings = bindSettingsDropdown(dropdown, settings, panel, {
    signal, openClass: 'oe-lp__dropdown--open', isReadOnly,
  })

  /** @param {Readonly<LinkPreviewData>} data */
  function render(data){
    const readOnly=isReadOnly()
    input.readOnly=readOnly
    wrapper.dataset.template=data.template
    const filled=!!data.url
    wrapper.classList.toggle('oe-lp--filled',filled)
    card.hidden=!filled
    actions.hidden=readOnly||!filled
    if(!filled)closeSettings()
    urlBar.hidden=false
    card.className='oe-lp__card oe-lp__card--'+data.template
    for(const [template,button] of templateButtons){
      button.classList.toggle('oe-lp__tpl-btn--active',template===data.template)
      button.setAttribute('aria-pressed',String(template===data.template))
    }
    if(filled)setSafeUrlAttribute(card,'href',data.url,'external')
    else card.removeAttribute('href')
    title.textContent=data.title||data.url
    description.textContent=data.description
    domainText.textContent=data.domain||host(data.url)
    for(const element of [favicon,largeFavicon,urlFavicon]){
      element.hidden=!data.favicon
      if(data.favicon)setSafeUrlAttribute(element,'src',data.favicon,'media')
      else element.removeAttribute('src')
    }
    largeFavicon.hidden=!data.favicon||data.template!=='notion'
    favicon.hidden=!data.favicon||data.template==='notion'
    if(data.image){
      imageWrap.hidden=data.template==='minimal'||data.template==='notion'
      setSafeUrlAttribute(image,'src',data.image,'media')
    }else{
      imageWrap.hidden=true
      image.removeAttribute('src')
    }
  }

  return {wrapper,input,closeSettings,render}
}
