/* App-shell coordination kept separate from feature modules. */
(() => {
  'use strict';
  const nav = document.getElementById('mainMobileNav');
  const app = document.getElementById('mainApp');
  if (!app) return;
  let scheduled = false;
  function syncWorkspaceChrome() {
    scheduled = false;
    const activeView = document.querySelector('#mainApp .view.active');
    const isBusiness = activeView?.id === 'view-business';
    document.body.classList.toggle('business-workspace-active', isBusiness);
    if (nav) {
      nav.hidden = isBusiness;
      if (isBusiness) nav.setAttribute('aria-hidden', 'true');
      else nav.removeAttribute('aria-hidden');
    }
    // Screen readers get the same "where am I" cue the .active styling gives
    // sighted users, in both the sidebar and the mobile bar.
    const activeId = activeView?.id?.replace('view-', '');
    document.querySelectorAll('[data-view]').forEach(button => {
      if (activeId && button.dataset.view === activeId) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (isBusiness) {
      const backdrop = document.getElementById('mobileMoreBackdrop');
      if (backdrop && !backdrop.hidden) {
        backdrop.hidden = true;
        document.body.classList.remove('mobile-more-open');
        document.getElementById('mobileMoreButton')?.setAttribute('aria-expanded', 'false');
      }
    }
  }
  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(syncWorkspaceChrome);
  }
  document.addEventListener('click', event => {
    if (event.target.closest('[data-view], [data-go], [data-workspace]')) scheduleSync();
  }, true);
  new MutationObserver(scheduleSync).observe(app, {
    subtree: true,
    attributes: true,
    attributeFilter: ['class']
  });
  window.addEventListener('mt:user-ready', scheduleSync);
  window.addEventListener('pageshow', scheduleSync);
  syncWorkspaceChrome();

  /* Overlay dialogs (#modal, #settingsOverlay, #workspaceChooser) declare
     role="dialog" aria-modal="true" in index.html; this makes the keyboard
     behavior match: focus moves in on open, Tab stays inside, Escape closes
     (except the workspace chooser, which requires a choice), and focus
     returns to the opener on close. Visibility is the existing .hidden
     class, so a MutationObserver covers every open/close path without
     touching the modules that own them. */
  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  const dialogs = [
    { id: 'modal', close: () => document.getElementById('closeModal')?.click() },
    { id: 'settingsOverlay', close: () => document.getElementById('settingsOverlay')?.classList.add('hidden') },
    { id: 'workspaceChooser', close: null }
  ];
  let openDialog = null;
  let returnFocusTo = null;
  function visibleFocusables(root) {
    return [...root.querySelectorAll(FOCUSABLE)].filter(el =>
      !el.hidden && !el.closest('.hidden') && el.getClientRects().length > 0);
  }
  function onDialogToggle(entry) {
    const el = document.getElementById(entry.id);
    if (!el) return;
    const isOpen = !el.classList.contains('hidden');
    if (isOpen && openDialog !== entry) {
      openDialog = entry;
      returnFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // Land on the first field/button, not the × in the corner.
      const targets = visibleFocusables(el).filter(t => !t.classList.contains('modal-close'));
      (targets[0] || visibleFocusables(el)[0])?.focus();
    } else if (!isOpen && openDialog === entry) {
      openDialog = null;
      if (returnFocusTo && document.contains(returnFocusTo)) returnFocusTo.focus();
      returnFocusTo = null;
    }
  }
  dialogs.forEach(entry => {
    const el = document.getElementById(entry.id);
    if (!el) return;
    new MutationObserver(() => onDialogToggle(entry)).observe(el, {
      attributes: true,
      attributeFilter: ['class']
    });
    onDialogToggle(entry);
  });
  document.addEventListener('keydown', event => {
    if (!openDialog) return;
    const el = document.getElementById(openDialog.id);
    if (!el || el.classList.contains('hidden')) return;
    if (event.key === 'Escape' && openDialog.close) {
      event.preventDefault();
      openDialog.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const targets = visibleFocusables(el);
    if (!targets.length) return;
    const first = targets[0];
    const last = targets[targets.length - 1];
    if (event.shiftKey && (document.activeElement === first || !el.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !el.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  }, true);
})();
