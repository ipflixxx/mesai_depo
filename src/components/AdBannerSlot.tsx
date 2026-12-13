import React, { useCallback, useEffect, useRef, useState } from 'react';
import { resolveAdMobConfig } from '../config/adConfig';
import { isNativeAndroidPlatform } from '../native/mesaiUpdater';
import {
  BannerAdSnapshot,
  adService,
  hideAdaptiveBannerForSlot,
  setBannerSuppressed,
  showAdaptiveBannerForSlot,
  subscribeBannerState,
  updateAdaptiveBannerSlotBounds,
} from '../services/adService';

interface AdBannerSlotProps {
  slotId: 'dashboard' | 'stats' | 'earnings' | 'calculators' | 'settings';
}

function isTextEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'].includes(
      inputType
    );
  }
  return target.isContentEditable;
}

export const AdBannerSlot: React.FC<AdBannerSlotProps> = ({ slotId }) => {
  const isNative = isNativeAndroidPlatform();
  const config = resolveAdMobConfig();
  const adsActive = isNative && config.adsEnabled;

  const slotRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const hasShownRef = useRef(false);
  const lastSentBoundsRef = useRef<string>('');
  const [bannerState, setBannerState] = useState<BannerAdSnapshot>(() =>
    adService.getBannerSnapshot()
  );

  const measureBounds = useCallback(() => {
    const el = slotRef.current;
    if (!el || typeof window === 'undefined') return null;

    const rect = el.getBoundingClientRect();
    const width = Math.max(200, Math.round(rect.width || el.parentElement?.clientWidth || 320));
    const navEl = document.querySelector<HTMLElement>('[data-mesai-bottom-nav="true"]');
    const navTop = navEl ? navEl.getBoundingClientRect().top : window.innerHeight - 64;

    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width,
      viewportWidth: Math.round(window.innerWidth || 360),
      viewportTopSafe: 0,
      viewportBottomSafe: Math.max(0, Math.round(navTop)),
    };
  }, []);

  const syncBounds = useCallback(
    (forceShow = false) => {
      if (!adsActive) return;
      const bounds = measureBounds();
      if (!bounds) return;

      const sig = `${bounds.x}:${bounds.y}:${bounds.width}:${bounds.viewportWidth}:${bounds.viewportBottomSafe}`;
      if (!forceShow && hasShownRef.current) {
        if (sig === lastSentBoundsRef.current) return;
        lastSentBoundsRef.current = sig;
        void updateAdaptiveBannerSlotBounds(slotId, bounds);
        return;
      }

      hasShownRef.current = true;
      lastSentBoundsRef.current = sig;
      void showAdaptiveBannerForSlot(slotId, bounds);
    },
    [adsActive, measureBounds, slotId]
  );

  // Subscribe to native banner state (loaded, heightCss, suppressed)
  useEffect(() => {
    if (!adsActive) return;
    return subscribeBannerState(setBannerState);
  }, [adsActive]);

  // Global DOM modal + keyboard guard so native banner never overlaps dialogs or soft keyboard
  useEffect(() => {
    if (!adsActive) return;

    const updateDomModalSuppression = () => {
      const hasModal = document.querySelector('[aria-modal="true"]') !== null;
      setBannerSuppressed(`dom-modal:${slotId}`, hasModal);
    };

    const observer = new MutationObserver(updateDomModalSuppression);
    observer.observe(document.body, { childList: true, subtree: true });
    updateDomModalSuppression();

    const baseViewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const updateKeyboardSuppression = () => {
      const activeKeyboardFocus = isTextEditableElement(document.activeElement);
      const vvHeight = window.visualViewport?.height ?? window.innerHeight;
      const viewportShrunk = baseViewportHeight > 0 && vvHeight < baseViewportHeight * 0.78;
      setBannerSuppressed(`keyboard:${slotId}`, activeKeyboardFocus || viewportShrunk);
    };

    const handleFocusOut = () => {
      window.setTimeout(updateKeyboardSuppression, 60);
    };

    document.addEventListener('focusin', updateKeyboardSuppression);
    document.addEventListener('focusout', handleFocusOut);
    window.visualViewport?.addEventListener('resize', updateKeyboardSuppression);

    return () => {
      observer.disconnect();
      document.removeEventListener('focusin', updateKeyboardSuppression);
      document.removeEventListener('focusout', handleFocusOut);
      window.visualViewport?.removeEventListener('resize', updateKeyboardSuppression);
      setBannerSuppressed(`dom-modal:${slotId}`, false);
      setBannerSuppressed(`keyboard:${slotId}`, false);
    };
  }, [adsActive, slotId]);

  // Show banner on mount & track scroll/resize smoothly
  useEffect(() => {
    if (!adsActive) return;

    hasShownRef.current = false;
    lastSentBoundsRef.current = '';

    const scheduleSync = (forceShow = false) => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        syncBounds(forceShow);
      });
    };

    scheduleSync(true);

    const handleScrollOrResize = () => scheduleSync(false);
    window.addEventListener('scroll', handleScrollOrResize, { passive: true });
    window.addEventListener('resize', handleScrollOrResize, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && slotRef.current) {
      resizeObserver = new ResizeObserver(() => scheduleSync(false));
      resizeObserver.observe(slotRef.current);
    }

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      window.removeEventListener('scroll', handleScrollOrResize);
      window.removeEventListener('resize', handleScrollOrResize);
      resizeObserver?.disconnect();
      void hideAdaptiveBannerForSlot(slotId);
    };
  }, [adsActive, slotId, syncBounds]);

  // Re-sync coordinates whenever loaded height or suppression state flips
  useEffect(() => {
    if (!adsActive) return;
    if (!bannerState.suppressed) {
      const id = window.requestAnimationFrame(() => {
        syncBounds(true);
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [adsActive, bannerState.loaded, bannerState.heightCss, bannerState.suppressed, syncBounds]);

  if (!adsActive) {
    return null;
  }

  const shouldReserveHeight =
    bannerState.loaded && !bannerState.suppressed && bannerState.heightCss > 0;

  return (
    <div
      ref={slotRef}
      data-testid={`ad-banner-slot-${slotId}`}
      aria-hidden={!shouldReserveHeight}
      className={`w-full overflow-hidden transition-[height] duration-150 ${
        shouldReserveHeight ? 'rounded-2xl' : 'h-0'
      }`}
      style={shouldReserveHeight ? { height: `${bannerState.heightCss}px` } : undefined}
    />
  );
};
