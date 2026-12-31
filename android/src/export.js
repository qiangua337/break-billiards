// WebView cannot hand a blob: URL to Android's download manager. Keep the
// original Blob until the click, even when the URL is revoked immediately.
(() => {
  const nonce = '__PORT_NONCE__'
  const links = new Map()
  let channel, pending, offset = 0
  function sendChunk({data}) {
    if (data === 'cancel') { pending = null; return }
    if (!pending || data !== 'next') return
    if (offset >= pending.size) {
      channel.postMessage('E')
      pending = null
      return
    }
    const part = pending.slice(offset, offset + 48 * 1024)
    offset += part.size
    const reader = new FileReader()
    reader.onload = () => channel.postMessage('D' + reader.result.split(',')[1])
    reader.onerror = () => { pending = null; channel.postMessage('X') }
    reader.readAsDataURL(part)
  }
  function install(e) {
    if (e.data !== nonce || !e.ports || !e.ports[0]) return
    window.removeEventListener('message', install)
    channel = e.ports[0]
    channel.onmessage = sendChunk
  }
  window.addEventListener('message', install)
  const create = URL.createObjectURL.bind(URL)
  const revoke = URL.revokeObjectURL.bind(URL)
  URL.createObjectURL = object => {
    const url = create(object)
    if (object instanceof Blob &&
        /^(application\/(json|octet-stream)|text\/(plain|json)|$)/i.test(object.type)) {
      if (links.size >= 8) links.delete(links.keys().next().value)
      links.set(url, object)
    }
    return url
  }
  URL.revokeObjectURL = url => { links.delete(url); revoke(url) }
  function save(link) {
    if (!channel || !link || !link.hasAttribute('download') || !link.href.startsWith('blob:')) return false
    const blob = links.get(link.href)
    if (!blob || !(/\.json$/i.test(link.download) || /application\/json/i.test(blob.type))) return false
    if (pending) return true
    if (blob.size > 128 * 1024 * 1024) { channel.postMessage('L'); return true }
    pending = blob
    offset = 0
    channel.postMessage('S' + link.download.slice(0, 96))
    return true
  }
  const click = HTMLAnchorElement.prototype.click
  HTMLAnchorElement.prototype.click = function () {
    if (!save(this)) click.call(this)
  }
  document.addEventListener('click', event => {
    if (save(event.target.closest?.('a[download]'))) event.preventDefault()
  }, true)
  return true
})()
