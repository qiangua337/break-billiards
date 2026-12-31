// Room numbers are still six digits. A copy-friendly invitation also carries
// the entire 16-byte invite, never a player's private seat credential.
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const room=/^[0-9]{6}$/
const key=/^[0-9a-f]{32}$/i

// The two trailing characters catch transcription errors. They are not an
// authentication mechanism; admission is always decided by the room server.
function check(digits){
  let n=0
  for(const ch of digits)n=(n*37+alphabet.indexOf(ch))%1021
  return alphabet[n>>5]+alphabet[n&31]
}

export function compactInvite(code,invite){
  if(Number.isInteger(code))code=String(code)
  if(typeof code!=='string'||!room.test(code)||typeof invite!=='string'||!key.test(invite))return ''
  // 2 zero bits followed by 128 key bits produce 26 five-bit symbols.
  let bits=2,buffer=0,body=''
  for(const hex of invite){
    buffer=(buffer<<4)|parseInt(hex,16)
    bits+=4
    if(bits>=5){
      bits-=5
      body+=alphabet[buffer>>bits]
      buffer&=(1<<bits)-1
    }
  }
  const groups=(body+check(code+body)).match(/.{1,5}/g)
  return 'BREAK-'+code+'-'+groups.join('-')
}

function unpack(digits){
  const code=digits.slice(0,6),body=digits.slice(6,-2)
  if(!room.test(code)||body.length!==26||body[0]>'7'||check(code+body)!==digits.slice(-2))return null
  let bits=-2,buffer=0,invite=''
  for(const symbol of body){
    const n=alphabet.indexOf(symbol)
    if(n<0)return null
    buffer=(buffer<<5)|n
    bits+=5
    while(bits>=4){
      bits-=4
      invite+=(buffer>>bits).toString(16)
      buffer&=(1<<bits)-1
    }
  }
  return {code,key:invite}
}

const wrap=/[\s\u200b\ufeff]/
const startOK=c=>!c||/[\s，。！？、：；「『（【《“‘(<\[{"':\u3400-\u9fff]/.test(c)
function endOK(rest){
  if(!rest)return true
  if(/^[\s\u200b\ufeff]/.test(rest))return !/^[\s\u200b\ufeff]+[&#%?=]/.test(rest)
  return /^[，。！？、：；）〉」』】》”’)\]}>"'\u3400-\u9fff]/.test(rest)||/^[.,!;](?:$|\s)/.test(rest)
}

function command(text,offset){
  if(!startOK(text[offset-1]))return null
  let i=offset+5,digits=''
  while(digits.length<34&&i<text.length){
    const char=text[i++]
    if(wrap.test(char)||/[-‐‑–—－]/.test(char))continue
    if(!/[A-Za-z0-9]/.test(char))return null
    digits+=char.toUpperCase()
  }
  if(digits.length!==34||!endOK(text.slice(i)))return null
  return unpack(digits)
}

function allowed(origin,origins){
  const list=typeof origins==='string'?[origins]:origins
  if(!Array.isArray(list)&&!(list instanceof Set))return false
  for(const candidate of list){
    if(typeof candidate==='string'&&candidate.replace(/\/$/,'')===origin)return true
  }
  return false
}
function link(text,offset,origins){
  if(!startOK(text[offset-1]))return null
  // Never resolve an arbitrary URI to a relative link. Check the authority
  // and literal path before URL normalisation, then compare complete origins.
  const m=/^([hH][tT][tT][pP][sS]?:\/\/(?:[a-zA-Z0-9.-]+|\[[a-fA-F0-9:]+\])(?::[0-9]{1,5})?)(?:\/(?:index\.html)?)?\s*\?\s*room\s*=\s*((?:[0-9]\s*){5}[0-9])/.exec(text.slice(offset))
  if(!m)return null
  try{if(!allowed(new URL(m[1]).origin,origins))return null}catch{return null}
  const code=m[2].replace(/\s/g,''),tail=text.slice(offset+m[0].length)
  if(!/^\s*(?:#|%23)/.test(tail))return endOK(tail)?{code,key:''}:null
  const pair=/^\s*(?:#|%23)\s*pair\s*(?:=|%3[dD])\s*((?:[0-9a-fA-F]\s*){31}[0-9a-fA-F])/.exec(tail)
  if(!pair||!endOK(tail.slice(pair[0].length)))return null
  return {code,key:pair[1].replace(/\s/g,'').toLowerCase()}
}

// A bare room number remains useful for legacy account rooms. It never
// substitutes for a missing guest key. Conflicting invitations fail closed.
export function parseInvite(text,origins){
  if(typeof text!=='string'||text.length>2048||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text))return null
  if(/(?:javascript|data|file|blob):/i.test(text))return null
  const input=text.replace(/[\u200b\ufeff]/g,'').trim()
    .replace(/[０-９＃％？＝＆]/g,ch=>String.fromCharCode(ch.charCodeAt(0)-0xfee0))
  if(room.test(input))return {code:input,key:''}
  const urls=[...input.matchAll(/[a-z][a-z0-9+.-]*:\/\//gi)]
  const tokens=[...input.matchAll(/BREAK(?=(?:[\s‐‑–—－-]*\d){6})/gi)].filter(m=>startOK(input[m.index-1]))
  if(urls.length>1||tokens.length>1)return null
  const url=urls.length?link(input,urls[0].index,origins):null
  const token=tokens.length?command(input,tokens[0].index):null
  if((urls.length&&!url)||(tokens.length&&!token))return null
  if(url&&token&&(url.code!==token.code||(url.key&&token.key!==url.key)))return null
  return token||url
}
