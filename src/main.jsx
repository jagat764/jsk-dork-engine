import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, Crosshair, LayoutGrid, BookOpen, Clock3, Bookmark, Settings2, ChevronDown, ChevronRight, ArrowUpRight, Plus, SlidersHorizontal, Copy, Check, X, Globe2, FileText, FolderOpen, Cloud, Database, MessagesSquare, Code2, Network, FlaskConical, Sparkles, Command, ExternalLink, RotateCcw, Trash2, Menu, ShieldCheck, Info, LoaderCircle } from 'lucide-react';
import './style.css';
import { mergeResults, pageEngineStatuses } from './search-results.js';

const presets = [
  {id:'documents', title:'Documents & PDFs', desc:'Find publicly indexed documents and files.', icon:FileText, color:'mint', query:'filetype:pdf', tag:'FILES'},
  {id:'directories', title:'Open directories', desc:'Explore publicly listed directories.', icon:FolderOpen, color:'yellow', query:'intitle:"index of"', tag:'DISCOVERY'},
  {id:'cloud', title:'Cloud shares', desc:'Find publicly shared cloud resources.', icon:Cloud, color:'blue', query:'(site:drive.google.com OR site:dropbox.com OR site:onedrive.live.com)', tag:'CLOUD'},
  {id:'datasets', title:'Datasets', desc:'Discover data for your next project.', icon:Database, color:'purple', query:'(filetype:csv OR filetype:xlsx) dataset', tag:'DATA'},
  {id:'forums', title:'Forums & discussions', desc:'Uncover conversations across the web.', icon:MessagesSquare, color:'pink', query:'(inurl:forum OR inurl:thread)', tag:'COMMUNITY'},
  {id:'code', title:'Code & configs', desc:'Find indexed code and configuration files.', icon:Code2, color:'orange', query:'(site:github.com OR site:gitlab.com) (filetype:yaml OR filetype:json)', tag:'DEVELOPMENT'},
  {id:'subdomains', title:'Subdomains', desc:'Discover indexed subdomains of a site.', icon:Network, color:'blue', query:'site:*.example.com -site:example.com', tag:'RECON'},
  {id:'research', title:'Research papers', desc:'Find scholarly articles and publications.', icon:FlaskConical, color:'purple', query:'(filetype:pdf OR site:arxiv.org) research', tag:'RESEARCH'},
];
const operators = [
 {key:'site', label:'site:', placeholder:'example.com', help:'Include a domain'},
 {key:'exclude', label:'-site:', placeholder:'example.com', help:'Exclude a domain'},
 {key:'filetype', label:'filetype:', placeholder:'pdf, docx, csv...', help:'File extension'},
 {key:'ext', label:'ext:', placeholder:'pdf, txt...', help:'Alternative extension'},
 {key:'intitle', label:'intitle:', placeholder:'Words in page title', help:'Words in title'},
 {key:'inurl', label:'inurl:', placeholder:'Words in URL', help:'Words in URL'},
 {key:'intext', label:'intext:', placeholder:'Words in page text', help:'Words in text'},
 {key:'exact', label:'"exact"', placeholder:'Exact phrase', help:'Exact phrase'},
 {key:'or', label:'OR', placeholder:'term one, term two', help:'Separate alternatives with commas'},
 {key:'after', label:'after:', placeholder:'YYYY-MM-DD', help:'Published after'},
 {key:'before', label:'before:', placeholder:'YYYY-MM-DD', help:'Published before'},
];
const fieldPrefix = {site:'site:',exclude:'-site:',filetype:'filetype:',ext:'ext:',intitle:'intitle:',inurl:'inurl:',intext:'intext:',after:'after:',before:'before:'};
const quote = value => /\s/.test(value) ? `"${value.replace(/"/g,'')}"` : value;
function buildQuery(base, fields) {
 const pieces = [base.trim()];
 operators.forEach(({key}) => {
  const value = (fields[key] || '').trim(); if (!value) return;
  if (key === 'exact') pieces.push(`"${value.replace(/"/g,'')}"`);
  else if (key === 'or') { const values = value.split(',').map(x=>x.trim()).filter(Boolean).map(quote); if (values.length) pieces.push(`(${values.join(' OR ')})`); }
  else pieces.push(fieldPrefix[key] + quote(value));
 });
 return pieces.filter(Boolean).join(' ');
}
const launchers = [
 {name:'Bing', color:'#57bda8', url:'https://www.bing.com/search?q='},
 {name:'GitHub repositories', color:'#b8ea95', url:'https://github.com/search?type=repositories&q='},
];
function stored(key, fallback) { try { const value = JSON.parse(localStorage.getItem(key)); return Array.isArray(value) ? value.filter(item => item && typeof item.query === 'string' && typeof item.time === 'number' && Number.isFinite(item.time)) : fallback; } catch { return fallback; } }
function App() {
 const [base,setBase] = useState(''); const [fields,setFields] = useState({}); const searchInput = useRef(null); const searchRequest = useRef(null);
 const [activeFields,setActiveFields] = useState(['site','filetype','intitle','inurl']);
 const [builderOpen,setBuilderOpen] = useState(true); const [view,setView] = useState('search');
 const [history,setHistory] = useState(()=>stored('jsk-history',[])); const [saved,setSaved] = useState(()=>stored('jsk-saved',[]));
 const [results,setResults] = useState(null); const [resultSource,setResultSource] = useState('All'); const [showLowRelevance,setShowLowRelevance] = useState(false); const [searchQuery,setSearchQuery] = useState(''); const [loading,setLoading] = useState(false); const [error,setError] = useState('');
 const [moreLoading,setMoreLoading] = useState(false); const [page,setPage] = useState(1); const [searchEngines,setSearchEngines] = useState([]); const [pageNotice,setPageNotice] = useState('');
 const [engines,setEngines] = useState(['bing','github']); const [copied,setCopied] = useState(false); const [mobileNav,setMobileNav] = useState(false);
 const query = useMemo(()=>buildQuery(base,fields),[base,fields]);
 useEffect(()=>{ const onKeyDown = event => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setView('search'); requestAnimationFrame(()=>searchInput.current?.focus()); } }; window.addEventListener('keydown',onKeyDown); return ()=>window.removeEventListener('keydown',onKeyDown); },[]);
 useEffect(()=>{try {localStorage.setItem('jsk-history',JSON.stringify(history));} catch {}},[history]);
 useEffect(()=>{try {localStorage.setItem('jsk-saved',JSON.stringify(saved));} catch {}},[saved]);
 const cancelSearch = () => { searchRequest.current?.abort(); searchRequest.current = null; setLoading(false); setMoreLoading(false); };
 const loadQuery = q => { cancelSearch(); setBase(q); setFields({}); setView('search'); setResults(null); setError(''); window.scrollTo({top:0,behavior:'smooth'}); };
 const addHistory = q => setHistory(old=>[{query:q, time:Date.now()},...old.filter(item=>item.query!==q)].slice(0,50));
 const doSearch = async (q=query) => {
  q=q.trim(); if (!q) {setError('Add a search term or operator to get started.'); return;} if (!engines.length) {setError('Select at least one search source.');return;}
  cancelSearch(); const controller = new AbortController(); searchRequest.current = controller;
  setView('search');setError('');setLoading(true);setResults(null);setShowLowRelevance(false);setResultSource('All');setSearchQuery(q);setSearchEngines([...engines]);setPage(1);setPageNotice('');addHistory(q);
  try { const res = await fetch(`/api/search?q=${encodeURIComponent(q)}&engines=${engines.join(',')}`, { signal: controller.signal }); const data=await res.json(); if(!res.ok) throw new Error(data.error || 'Search failed'); if (searchRequest.current === controller) setResults(data); }
  catch(e){if (e.name !== 'AbortError' && searchRequest.current === controller) setError(e.message || 'Could not reach the search server.');} finally{if (searchRequest.current === controller) { searchRequest.current = null; setLoading(false); setMoreLoading(false); }}
 };
 const loadMore = async () => {
  if (!results || moreLoading || loading || searchRequest.current) return;
  const nextPage = page + 1; const controller = new AbortController(); searchRequest.current = controller;
  setMoreLoading(true); setPageNotice(''); setError('');
  try {
   const res = await fetch(`/api/search?q=${encodeURIComponent(searchQuery)}&engines=${searchEngines.join(',')}&page=${nextPage}`, { signal: controller.signal });
   const data = await res.json(); if (!res.ok) throw new Error(data.error || 'Could not load more results.');
   if (searchRequest.current !== controller) return;
   const merged = mergeResults(results.results, data.results);
   setResults({...data, ...merged, engines: pageEngineStatuses(data.engines, results.results, data.results)}); setPage(nextPage);
   setPageNotice(merged.added ? `Added ${merged.added} new result${merged.added===1?'':'s'}.` : 'No new results on this page. Providers may repeat results or have reached their limit; you can try the next page or open the search directly.');
  } catch (e) { if (e.name !== 'AbortError' && searchRequest.current === controller) setPageNotice(e.message || 'Could not load more results. Try again.'); }
  finally { if (searchRequest.current === controller) { searchRequest.current = null; setMoreLoading(false); } }
 };
 const sourceResults = results?.results.filter(r=>resultSource==='All' || r.sources.includes(resultSource)) ?? [];
 const sourceLowRelevanceCount = sourceResults.filter(r=>r.lowRelevance).length;
 const saveQuery = () => { if(!query) {setError('Build a query before saving it.');return;} setSaved(old=>old.some(item=>item.query===query)?old:[{query,time:Date.now()},...old]); };
 const isSaved = saved.some(item=>item.query===query) && !!query;
 const copy = async () => {if(!query)return; try { await navigator.clipboard.writeText(query); setCopied(true);setTimeout(()=>setCopied(false),1800);} catch {setError('Clipboard unavailable. Select the query to copy it manually.');} };
 const nav = [ ['search',Crosshair,'Power Search'], ['presets',LayoutGrid,'Dork Presets'], ['builder',SlidersHorizontal,'Query Builder'] ];
 const navigate = target => {setMobileNav(false);if(target==='builder'){setView('search');setBuilderOpen(true);setTimeout(()=>document.getElementById('builder')?.scrollIntoView({behavior:'smooth'}),50);}else {setView(target);window.scrollTo({top:0,behavior:'smooth'});}};
 return <div className="app-shell">
  <aside className={`sidebar ${mobileNav?'mobile-open':''}`}>
   <div className="brand"><div className="brand-mark"><Crosshair size={24}/></div><div><strong>JSK<span>.</span></strong><small>DORK ENGINE</small></div><button className="mobile-close icon-btn" onClick={()=>setMobileNav(false)} aria-label="Close menu"><X size={18}/></button></div>
   <div className="nav-label">WORKSPACE</div><nav>{nav.map(([id,Icon,label])=><button key={id} className={`nav-item ${(view===id || (id==='builder'&&false))?'active':''}`} onClick={()=>navigate(id)}><Icon size={17}/><span>{label}</span>{id==='search'&&<span className="nav-shortcut">⌘ K</span>}</button>)}</nav>
   <div className="nav-label library-label">YOUR LIBRARY</div><nav><button className={`nav-item ${view==='history'?'active':''}`} onClick={()=>navigate('history')}><Clock3 size={17}/><span>Search History</span><b>{history.length}</b></button><button className={`nav-item ${view==='saved'?'active':''}`} onClick={()=>navigate('saved')}><Bookmark size={17}/><span>Saved Dorks</span><b>{saved.length}</b></button></nav>
   <div className="sidebar-bottom"><div className="sidebar-tip"><div className="tip-icon"><Sparkles size={15}/></div><strong>Search smarter.</strong><p>Use operators to find exactly what you're looking for.</p><button onClick={()=>navigate('builder')}>Explore the builder <ArrowUpRight size={13}/></button></div><div className="side-footer"><span className="status-dot"/> SYSTEM READY <span>v1.0</span></div></div>
  </aside>
  <main className="main"><header className="topbar"><button className="mobile-menu icon-btn" onClick={()=>setMobileNav(true)} aria-label="Open menu"><Menu size={20}/></button><div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14}/><strong>{view==='search'?'Power Search':view==='presets'?'Dork Presets':view==='history'?'Search History':'Saved Dorks'}</strong></div><div className="header-right"><span className="online"><i/> ALL SYSTEMS READY</span><div className="header-divider"/><div className="avatar">J</div></div></header>
  <div className="content">
   {(view==='search'||view==='presets') && <><div className="page-heading"><div><div className="eyebrow"><span/> THE OSINT WORKSPACE</div><h1>{view==='search'?'Search beyond the surface': 'Explore the preset library'}<span className="heading-dot">.</span></h1><p>{view==='search'?'A little more precision. A lot more discovery.':'A head start for whatever you’re looking for.'}</p></div><div className="heading-decoration"><Crosshair size={21}/><span>BUILT FOR<br/><b>DISCOVERY</b></span></div></div>
   {view==='search' && <><section className="search-panel"><div className="panel-topline"><div><span className="section-number">01</span><span className="panel-label">POWER SEARCH</span><span className="small-tag">MULTI-ENGINE</span></div><span className="panel-caption"><span className="status-dot"/> READY TO SEARCH</span></div>
    <div className="search-box"><Search size={21}/><input ref={searchInput} value={base} onChange={e=>setBase(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')doSearch()}} placeholder="Enter keywords or a dork query..." aria-label="Search query"/><button onClick={()=>doSearch()} disabled={loading}>{loading?<LoaderCircle className="spin" size={17}/>:<Search size={17}/>} Search <span>↗</span></button></div>
    <div className="search-hint"><span><Command size={13}/> Build a precise query with operators below</span><span>PRESS ENTER TO SEARCH</span></div>
    <div className="source-row"><div className="source-title">SEARCH SOURCES <Info size={13}/></div><div className="source-options">{[['bing','Bing'],['github','GitHub repos']].map(([id,name])=><label key={id}><input type="checkbox" checked={engines.includes(id)} onChange={()=>setEngines(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id])}/><span className="custom-check"><Check size={11}/></span>{name}</label>)}</div><span className="source-note">Free &amp; no API key required</span></div>
    <div className="launch-row"><span>OPEN DIRECTLY IN</span><div className="launcher-buttons">{launchers.map(l=><button key={l.name} onClick={()=>{if(!query){setError('Add a query before opening an engine.');return;}addHistory(query);window.open(l.url+encodeURIComponent(query),'_blank','noopener,noreferrer');}}><i style={{background:l.color}}/>{l.name}<ArrowUpRight size={13}/></button>)}</div></div>
   </section>
   <section id="builder" className="builder-panel"><button className="builder-header" onClick={()=>setBuilderOpen(!builderOpen)} aria-expanded={builderOpen}><div className="builder-title"><div className="builder-icon"><SlidersHorizontal size={17}/></div><div><h2>Visual Query Builder <span>OPTIONAL</span></h2><p>Fine-tune your search with operators. No syntax memorization needed.</p></div></div><ChevronDown className={builderOpen?'':'closed'} size={18}/></button>
    {builderOpen&&<div className="builder-content"><div className="operator-heading"><span>ADD AN OPERATOR</span><span>CLICK TO ADD OR REMOVE</span></div><div className="operator-chips">{operators.map(op=><button key={op.key} className={activeFields.includes(op.key)?'selected':''} onClick={()=>{if(activeFields.includes(op.key)){setActiveFields(a=>a.filter(x=>x!==op.key));setFields(f=>({...f,[op.key]:''}));}else setActiveFields(a=>[...a,op.key]);}}><span>{activeFields.includes(op.key)?'−':'+'}</span> {op.label}</button>)}</div>
     {activeFields.length>0&&<div className="field-grid">{operators.filter(op=>activeFields.includes(op.key)).map(op=><div className="field" key={op.key}><label htmlFor={'field-'+op.key}>{op.help}</label><div><span>{op.label}</span><input id={'field-'+op.key} type={op.key==='after'||op.key==='before'?'date':'text'} placeholder={op.placeholder} value={fields[op.key]||''} onChange={e=>setFields({...fields,[op.key]:e.target.value})}/>{fields[op.key]&&<button aria-label={`Clear ${op.label}`} onClick={()=>setFields({...fields,[op.key]:''})}><X size={13}/></button>}</div></div>)}</div>}
     <div className="preview"><div><span className="preview-label"><i/> LIVE QUERY PREVIEW</span><code className={!query?'placeholder':''}>{query||'Your query will appear here...'}</code></div><div className="preview-actions"><button onClick={copy} title="Copy query" aria-label="Copy query">{copied?<Check size={16}/>:<Copy size={16}/>}</button><button onClick={saveQuery} title={isSaved?'Saved':'Save query'} aria-label="Save query"><Bookmark size={16} fill={isSaved?'currentColor':'none'}/></button><button onClick={()=>{cancelSearch();setBase('');setFields({});setResults(null);setError('');}} title="Reset query" aria-label="Reset query"><RotateCcw size={15}/></button></div></div>
    </div>}
   </section>
   {error&&<div className="error-banner"><Info size={16}/> {error}</div>}
   {(loading||results)&&<section className="results-section"><div className="section-heading"><div><div className="eyebrow muted">LIVE META-SEARCH</div><h2>Search results <span className="count-badge">{results?.results.length ?? '…'}</span></h2><p>Results for <strong>{searchQuery}</strong></p></div></div>{loading?<div className="empty-state"><LoaderCircle className="spin" size={23}/> Searching selected sources...</div>:<><div className="engine-status">{results.engines.map(e=><span key={e.key} className={e.status}><i/>{e.name}: {e.status==='ok'?`${e.count} results${e.message ? ` · ${e.message}` : ''}`:e.message}{(e.status!=='ok' || e.message) && launchers.find(l=>l.name===e.name) && <a href={launchers.find(l=>l.name===e.name).url+encodeURIComponent(searchQuery)} target="_blank" rel="noopener noreferrer">Open directly <ArrowUpRight size={12}/></a>}</span>)}</div><div className="result-filters" role="group" aria-label="Filter results by source">{['All','Bing','GitHub repositories'].filter(name=>name==='All'||searchEngines.includes(name==='Bing'?'bing':'github')).map(name=><button key={name} aria-pressed={resultSource===name} onClick={()=>setResultSource(name)}>{name}</button>)}</div>{sourceResults.filter(r=>!r.lowRelevance || showLowRelevance).length > 0 ? <div className="results-list">{sourceResults.filter(r=>!r.lowRelevance || showLowRelevance).map(r=><article className="result" key={r.url}><div className="result-url"><Globe2 size={13}/> {r.url}</div><a href={r.url} target="_blank" rel="noopener noreferrer">{r.title} <ArrowUpRight size={15}/></a><p>{r.snippet}</p><div className="result-sources">{r.sources.map(s=><span key={s}>{s}</span>)}{r.lowRelevance&&<span>Fewer query terms matched</span>}</div></article>)}</div>:<div className="empty-state"><Search size={23}/><strong>{sourceResults.length ? 'No close matches in result titles or snippets' : 'No results returned'}</strong><span>{sourceResults.length ? 'Try a direct search above, or show the other results below. Relevant pages may not include all your terms in their snippets.' : 'Sources may block automated requests or be temporarily unavailable. Try another query or open it directly above.'}</span></div>}{sourceLowRelevanceCount > 0 && <div className="relevance-notice"><span>{sourceLowRelevanceCount} result{sourceLowRelevanceCount===1?'':'s'} matched fewer query words in the title, snippet, or URL. This is an estimate, not a guarantee of relevance.</span><button onClick={()=>setShowLowRelevance(!showLowRelevance)}>{showLowRelevance?'Hide':'Show'} other results</button></div>}{searchEngines.some(e=>e==='bing'||e==='github') && <div className="pagination"><button onClick={loadMore} disabled={moreLoading}>{moreLoading?<><LoaderCircle className="spin" size={15}/> Loading...</>:<>Load more results <ChevronDown size={15}/></>}</button><span>Status counts are for the latest page. Bing may repeat pages; GitHub searches repositories only.</span></div>}{pageNotice && <p className="page-notice" role="status">{pageNotice}</p>}</>}</section>}
   </>}
   <section className="presets-section"><div className="section-heading"><div><div className="eyebrow muted"><span/> CURATED FOR YOU</div><h2>Explore dork presets <span className="count-badge">08</span></h2><p>Start with a template, then make it your own.</p></div>{view==='search'&&<button className="text-link" onClick={()=>navigate('presets')}>View all presets <ArrowUpRight size={15}/></button>}</div><div className="preset-grid">{presets.map(p=><button className="preset-card" key={p.id} onClick={()=>loadQuery(p.query)}><div className="card-top"><div className={`preset-icon ${p.color}`}><p.icon size={19}/></div><ArrowUpRight size={16}/></div><div className="card-text"><h3>{p.title}</h3><p>{p.desc}</p></div><div className="card-bottom"><span>{p.tag}</span><span>USE PRESET <ChevronRight size={13}/></span></div></button>)}</div></section></>}
   {(view==='history'||view==='saved')&&<section className="library-page"><div className="page-heading"><div><div className="eyebrow"><span/> YOUR LIBRARY</div><h1>{view==='history'?'Search history':'Saved dorks'}<span className="heading-dot">.</span></h1><p>{view==='history'?'Pick up where your last investigation left off.':'Your custom queries, ready whenever you are.'}</p></div></div><div className="library-head"><div><h2>{view==='history'?'Recent searches':'Your collection'} <span className="count-badge">{view==='history'?history.length:saved.length}</span></h2><p>Stored locally in this browser.</p></div>{(view==='history'?history:saved).length>0&&<button className="clear-button" onClick={()=>view==='history'?setHistory([]):setSaved([])}><Trash2 size={14}/> Clear all</button>}</div>{(view==='history'?history:saved).length===0?<div className="empty-state library-empty"><Bookmark size={24}/><strong>Nothing here yet</strong><span>{view==='history'?'Your searches will appear here.':'Save a query from the builder to find it here.'}</span><button onClick={()=>navigate('search')}>Go to Power Search <ArrowUpRight size={14}/></button></div>:<div className="library-list">{(view==='history'?history:saved).map(item=><div key={item.query} className="library-item"><div className="library-item-icon">{view==='history'?<Clock3 size={17}/>:<Bookmark size={17}/>}</div><button className="library-query" onClick={()=>loadQuery(item.query)}><strong>{item.query}</strong><span>{new Date(item.time).toLocaleString()}</span></button><button className="icon-btn" title="Remove" aria-label="Remove query" onClick={()=>view==='history'?setHistory(h=>h.filter(x=>x.query!==item.query)):setSaved(h=>h.filter(x=>x.query!==item.query))}><Trash2 size={16}/></button><button className="library-use" onClick={()=>loadQuery(item.query)}>Use query <ArrowUpRight size={14}/></button></div>)}</div>}</section>}
   <footer><span>© 2026 JSK DORK ENGINE <span className="footer-sep">/</span> MADE FOR THE CURIOUS</span><span><ShieldCheck size={14}/> Search responsibly. Respect privacy &amp; applicable laws.</span></footer>
  </div></main>
 </div>
}

createRoot(document.getElementById('root')).render(<App/>);
