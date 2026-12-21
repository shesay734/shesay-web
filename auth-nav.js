// Shared account control for the public SheSay site.
(() => {
  const nav = document.querySelector('.corporate-header .corporate-nav');
  const client = window.SheSay?.client;
  if (!nav || !client) return;

  const guestLink = nav.querySelector('a[href^="auth.html"]');
  if (guestLink) {
    // Corporate home uses the wallet as the account Home destination. Other
    // account links keep their page context (for example, support chat).
    if (guestLink.dataset.authHome === 'wallet') {
      guestLink.href = 'auth.html#register';
    } else {
      const next = location.pathname + location.search + location.hash;
      guestLink.href = 'auth.html?next=' + encodeURIComponent(next) + '#register';
    }
  }

  const footerJoinLinks = [...document.querySelectorAll('.corporate-footer a[href="auth.html#register"]')];
  const account = document.createElement('div');
  account.className = 'account-nav';
  account.hidden = true;
  account.innerHTML = `
    <button class="account-nav-trigger" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="account-nav-dropdown">
      <span class="account-nav-avatar" aria-hidden="true"><img alt="" hidden><span><svg viewBox="0 0 24 24" width="16" height="16" fill="#9e9e9e"><path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z"/></svg></span></span>
      <span class="account-nav-name"></span>
      <span class="account-nav-chevron" aria-hidden="true">⌄</span>
    </button>
    <div class="account-nav-dropdown" id="account-nav-dropdown" hidden>
      <a href="/web/" role="menuitem">Home</a>
      <button type="button" role="menuitem" class="account-nav-signout">Sign out</button>
    </div>`;
  // Right after the Join / Log In button, before the language menu.
  if (guestLink) guestLink.after(account);
  else nav.append(account);

  const trigger = account.querySelector('.account-nav-trigger');
  const dropdown = account.querySelector('.account-nav-dropdown');
  const nameEl = account.querySelector('.account-nav-name');
  const image = account.querySelector('img');
  const fallback = account.querySelector('.account-nav-avatar span');
  const signOutButton = account.querySelector('.account-nav-signout');
  let renderVersion = 0;
  const cacheKey = 'shesay-account-nav';

  function closeDropdown() {
    dropdown.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  }

  // The menu opens under the button's right edge. On narrow screens the
  // header wraps and the button can sit near the left edge, so slide the
  // menu sideways when it would run past either side of the screen.
  function placeDropdown() {
    if (dropdown.hidden) return;
    dropdown.style.right = '';
    const margin = 8;
    const viewportWidth = document.documentElement.clientWidth;
    const rect = dropdown.getBoundingClientRect();
    let shift = 0;
    if (rect.left < margin) shift = margin - rect.left;
    else if (rect.right > viewportWidth - margin) shift = viewportWidth - margin - rect.right;
    if (shift) dropdown.style.right = -shift + 'px';
  }

  trigger.addEventListener('click', () => {
    const willOpen = dropdown.hidden;
    dropdown.hidden = !willOpen;
    trigger.setAttribute('aria-expanded', String(willOpen));
    placeDropdown();
  });
  window.addEventListener('resize', placeDropdown);
  document.addEventListener('click', event => {
    if (!account.contains(event.target)) closeDropdown();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !dropdown.hidden) {
      closeDropdown();
      trigger.focus();
    }
  });

  function showGuest() {
    try { localStorage.removeItem(cacheKey); } catch (_) {}
    closeDropdown();
    account.hidden = true;
    if (guestLink) guestLink.hidden = false;
    footerJoinLinks.forEach(link => {
      link.href = 'auth.html#register';
      link.textContent = 'Join SheSay';
    });
  }

  async function refreshAccount() {
    const version = ++renderVersion;
    try {
      // getUser validates the existing session; anonymous auth isn't a signed-in member.
      const { data: { user }, error } = await client.auth.getUser();
      if (version !== renderVersion) return;
      if (error || !user || user.is_anonymous) {
        showGuest();
        return;
      }

      const { data: profile } = await client.from('profiles')
        .select('nickname,avatar_url')
        .eq('id', user.id)
        .maybeSingle();
      if (version !== renderVersion) return;

      const nickname = profile?.nickname || user.user_metadata?.nickname || user.email?.split('@')[0] || 'SheSay user';
      const avatarUrl = profile?.avatar_url || user.user_metadata?.avatar_url || '';
      try { localStorage.setItem(cacheKey, JSON.stringify({ id: user.id, nickname, avatarUrl })); } catch (_) {}
      showAccount(nickname, avatarUrl);
    } catch (error) {
      if (version === renderVersion) {
        console.warn('Could not load SheSay account menu:', error);
        showGuest();
      }
    }
  }

  // Draws the signed-in menu (also used at once from the cached account).
  function showAccount(nickname, avatarUrl) {
    nameEl.textContent = nickname;
    // The app's one default avatar: a grey person on #F0F2F5.
    fallback.hidden = false;
    image.hidden = true;
    image.removeAttribute('src');
    if (typeof avatarUrl === 'string' && /^https:\/\//i.test(avatarUrl)) {
      image.onload = () => { image.hidden = false; fallback.hidden = true; };
      image.onerror = () => { image.hidden = true; fallback.hidden = false; };
      image.src = avatarUrl;
    }

    closeDropdown();
    if (guestLink) guestLink.hidden = true;
    account.hidden = false;
    footerJoinLinks.forEach(link => {
      link.href = '/web/';
      link.textContent = 'Home';
    });
  }

  signOutButton.addEventListener('click', async () => {
    signOutButton.disabled = true;
    try {
      const { error } = await client.auth.signOut({ scope: 'local' });
      if (error) throw error;
      location.reload();
    } catch (error) {
      alert('Sign out failed. Please try again.');
      signOutButton.disabled = false;
    }
  });

  // Run after auth events, outside the callback to avoid blocking Supabase auth.
  client.auth.onAuthStateChange(() => setTimeout(refreshAccount, 0));
  // Show the account at once from the session stored on this device (and
  // the name/avatar seen last time); the server check below confirms it.
  client.auth.getSession().then(({ data: { session } }) => {
    const user = session?.user;
    if (!user || user.is_anonymous || !account.hidden) return;
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch (_) {}
    if (cached?.id !== user.id) cached = null;
    showAccount(
      cached?.nickname || user.user_metadata?.nickname || user.email?.split('@')[0] || 'SheSay user',
      cached?.avatarUrl || user.user_metadata?.avatar_url || '',
    );
  }).catch(() => {});
  refreshAccount();
})();
