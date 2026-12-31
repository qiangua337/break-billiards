(() => {
    'use strict'
    const api = window.webkit?.messageHandlers?.breakInvite
    if (!api) return
    const root = document.querySelector('#content')
    if (!root) return
    function addShare() {
        const copy = root.querySelector('#copyLink')
        if (!copy || root.querySelector('#inviteFriend')) return
        const button = document.createElement('button')
        button.id = 'inviteFriend'
        button.type = 'button'
        button.className = 'action'
        button.textContent = '分享给好友'
        copy.before(button)
    }
    new MutationObserver(addShare).observe(root, {childList: true, subtree: true})
    addShare()
    root.addEventListener('click', async (event) => {
        if (!event.isTrusted) return
        const button = event.target.closest('#inviteFriend, #copyLink')
        const url = root.querySelector('.shareLink')?.textContent?.trim()
        if (!button || !url) return
        event.preventDefault()
        event.stopImmediatePropagation()
        const copy = button.id === 'copyLink'
        try {
            await api.postMessage({ action: copy ? 'copy' : 'share', url })
            if (copy) button.textContent = '已复制邀请链接'
        } catch {
            button.textContent = '请长按上方链接复制'
        }
    }, true)
})()
