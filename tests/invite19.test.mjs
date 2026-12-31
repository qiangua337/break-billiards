import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compactInvite,parseInvite} from '../app/assets/invite19.mjs'

const origins=['https://pool.example.test','http://127.0.0.1:8790']
const code='123456',key='0123456789abcdef0123456789abcdef'
const expected={code,key},pair='#pair='+key
const base=origins[0]+'/?room='+code
const url=base+pair
const token='BREAK-123456-014D2-PF2DB-SQQG2-8T5CY-4TQKF-FPN'

test('Compact text code preserves six room digits and all 128 invitation bits',()=>{
  assert.equal(compactInvite(code,key),token)
  assert.equal(compactInvite(123456,key.toUpperCase()),token)
  const keys=['0'.repeat(32),'f'.repeat(32),key]
  for(let i=0;i<128;i++)keys.push((1n<<BigInt(i)).toString(16).padStart(32,'0'))
  for(const k of keys){
    const text=compactInvite('000017',k)
    assert.equal(text.length,46)
    assert.match(text,/^BREAK-000017-(?:[0-9A-HJKMNP-TV-Z]{5}-){5}[0-9A-HJKMNP-TV-Z]{3}$/)
    assert.deepEqual(parseInvite(text),{code:'000017',key:k})
  }
})

test('Chat text accepts a single embedded invite and normal wrapping',()=>{
  for(const text of [
    token,token.toLowerCase(),token.replaceAll('-',''),
    '来玩台球！复制【'+token+'】到好友房。',
    'BREAK 1.9　台球口令：'+token.replaceAll('-','－')+'。',
    token.replaceAll('-', '\r\n '),token.replaceAll('-', '‑'),
    '请复制 '+token.slice(0,19)+' \u200b \n'+token.slice(19)+' 加入房间！'
  ])assert.deepEqual(parseInvite(text,origins),expected,text)
})

test('Every single symbol substitution and unequal adjacent swap is detected',()=>{
  const plain=token.slice(6).replaceAll('-','')
  for(let i=0;i<plain.length;i++){
    for(const c of '0123456789ABCDEFGHJKMNPQRSTVWXYZ'){
      if(plain[i]!==c)assert.equal(parseInvite('BREAK-'+plain.slice(0,i)+c+plain.slice(i+1)),null)
    }
    if(i>0&&plain[i]!==plain[i-1]){
      const swapped=plain.slice(0,i-1)+plain[i]+plain[i-1]+plain.slice(i+1)
      assert.equal(parseInvite('BREAK-'+swapped),null)
    }
  }
})

test('Legacy numbers and same-origin links survive chat punctuation and encoded fragments',()=>{
  const legacy={code,key:''}
  for(const value of [' 123456 ','１２３４５６',base])assert.deepEqual(parseInvite(value,origins),legacy)
  for(const value of [
    url,'来打一局：'+url+'。','进来吧！\n（'+url+'）','['+url+']',url+'，欢迎加入！',
    url.replace('#','%23'),url.replace('#pair=','%23pair%3D'),
    url.replace('#pair=','＃pair＝'),url.replace('/?','/index.html?'),
    url.replace('https://pool','HTTPS://POOL'),
    url.replace(origins[0],origins[1]),
    base+'\n#pair='+key.slice(0,12)+' \n'+key.slice(12),
    base.replace('123456','123\n456')+pair
  ])assert.deepEqual(parseInvite(value,origins),expected,value)
  assert.deepEqual(parseInvite(url,new Set(origins)),expected)
  assert.deepEqual(parseInvite(url,origins[0]+'/'),expected)
  assert.equal(parseInvite(url),null)
})

test('Same invite can accompany a full link or one missing its fragment; conflicts never silently switch rooms',()=>{
  for(const value of [url+' '+token,token+'\n'+url,base+'\n口令：'+token,token+' '+base]){
    assert.deepEqual(parseInvite(value,origins),expected,value)
  }
  const other=compactInvite('654321',key)
  for(const value of [other+' '+token,other+' '+url,token+' '+url.replace(key,'a'.repeat(32)),url+' '+url,
    token+' '+url.replace('pool','other'),url+' '+token.slice(0,-1),base+'#pair=abcd '+token]){
    assert.equal(parseInvite(value,origins),null)
  }
})

test('Untrusted origins, extra URL fields, malformed markers and mixed sources are rejected',()=>{
  for(const value of [
    null,42,{},'',[],undefined,'abc123456','1234567','12-34-56','00001',token.slice(1),token+'x',token+'-4',
    'x'+token,token+'。'+token,'x'.repeat(2049),token+'\u202e',token+'\0',url.slice(0,-1),
    'javascript:'+url,'data:text/plain,'+url,'javascript:'+token,'https://x.invalid/?jump='+url,
    'https://x.invalid/?jump='+token,url.replace('https:','http:'),url.replace('.test/','.test:88/'),
    url.replace('pool.','user@pool.'),url.replace('pool.','pооl.'),url.replace('.test/','.test.evil/'),
    url.replace('.test/','.test@evil.test/'),url.replace('.test/','.test./'),
    url.replace('/?','/../?'),url.replace('/?','/%2e/?'),url.replace('/?','/other?'),
    url+'?bad',url+'&extra=yes',base+'&room=123456'+pair,base+'#',base+'#pair=',
    base+'%2523pair='+key,base+'%23pair=wrong',base+' #pair=malformed',url+'#pair='+key,
    base+' #pair='+key+'a',url+'@host',url+'/bad'
  ])assert.equal(parseInvite(value,origins),null,String(value))
  for(const bad of ['1',{},'1234567','12345O',null])assert.equal(compactInvite(bad,key),'')
  for(const bad of ['a'.repeat(31),'z'.repeat(32),{},null,key+'0'])assert.equal(compactInvite(code,bad),'')
})
