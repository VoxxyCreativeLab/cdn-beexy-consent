/*!
 * Beexy Consent v1.x, Cookie Consent Management
 * Copyright (c) 2025-2026 Voxxy Creative Lab Limited. All rights reserved.
 *
 * This software is proprietary and confidential. Unauthorized copying,
 * modification, distribution, or use of this file, via any medium, is
 * strictly prohibited without the express written permission of
 * Voxxy Creative Lab Limited.
 *
 * For licensing inquiries: hello@voxxycreativelab.com
 */
(function () {
    if (window.beexyConsentInitialized) return;
    window.beexyConsentInitialized = true;

    /* Banner release version (semver). Bumped every release. Reported in
       the log payload at the logEndpoint and surfaced to consumers via
       beexyConsentAPI. NOT the cookie schema version: that is cfg.version
       (frozen at '1'). See CLAUDE.md Rule 10 and src/banner/CONTEXT.md
       for the do-not-touch rationale.
       HARD RULE: the MAJOR stays '1' forever. Never '2.x'. Consumers pin
       the jsDelivr @1.x range, which floats across 1.y.z but can never
       reach 2.x (a literal @v1 tag is an immutable pin, not a floating
       alias). See CLAUDE.md Rule 11 and LESSONS.md (2026-05-29 incident;
       2026-09-18 immutable-pin correction). */
    var BANNER_VERSION = '1.19.1';

    /* Banner-owned cookie name. Single source of truth so the
       start-up upgrade, cfg, AUTO_NECESSARY_COOKIES, and the
       unknown-cookies filter (BACKLOG #21) all reference the
       same literal. GEO_COOKIE_NAME stays declared near the
       geo-fetch helpers (see ~L473). */
    var CONSENT_COOKIE_NAME = 'beexy_consent';

    /* ═══════════════════════════════════════════════
       CONFIGURATION
       Site owners set these BEFORE this script loads:

       window.beexyConsentRegion          = 'NL';
       window.beexyConsentLang            = 'nl';        // override language (optional)
       window.beexyConsentPrivacyUrl      = 'https://example.com/privacy';
       window.beexyConsentDataController  = 'Company Name';
       window.beexyConsentLogoUrl         = 'https://example.com/logo.png';
       window.beexyConsentFontUrl         = 'https://example.com/fonts/plus-jakarta-sans.css';
       window.beexyConsentLogEndpoint     = 'https://api.example.com/consent-log';
       window.beexyConsentLogExpired      = false;       // opt-in: also log the on-load 'expired' re-prompt (default off)
       window.beexyConsentPrimaryColor    = '#0b4650';   // buttons, tabs, active states
       // button text auto-computed from primary luminance
       window.beexyConsentBgColor         = '#f9f7f2';   // banner background
       window.beexyConsentTextColor       = '#0b4650';   // body text in banner
       window.beexyConsentWidgetPosition  = 'left';      // widget position: 'left' or 'right'
       window.beexyConsentWidgetLogoUrl   = '';           // override widget logo (URL to image)
       window.beexyConsentWidgetBgColor   = '#0b4650';   // widget background color
       window.beexyConsentWidgetContentColor = '#e6ff2b'; // widget icon & border color
       window.beexyConsentWidgetColorMode = 'buttons';   // widget colors: 'buttons' | 'banner' | 'manual' (1.17.0; unset = the two widget colors, as before)
       window.beexyConsentKnobColor       = 'background'; // "on" switch knob: 'background' (unset = the Button text color; Outline buttons: the Background color)
       window.beexyConsentOverlayColor    = 'text';      // blur layer: 'text' | 'background' (unset = the Primary color)
       window.beexyConsentButtonTextUppercase = true;    // button texts in capitals (unset = as written)
       window.beexyConsentAllowAllPosition = 'left';     // Allow all button on the left on wide screens (unset = on the right)
       window.beexyConsentCustomizeButtonStyle = 'outline'; // opt-in Customize button in the outline look (unset = the same style as Allow all)
       window.beexyConsentAgencyLogoUrl   = '';           // agency badge logo (replaces Voxxy badge)
       window.beexyConsentAgencyUrl       = '';           // agency website URL (replaces Voxxy URL)
       ═══════════════════════════════════════════════ */

    /* Voxxy Creative Lab, brand palette (used by tiered branding) */
    var VOXXY = {
        cream:  '#f9f7f2',
        red:    '#ef233c',
        neon:   '#e6ff2b',
        teal:   '#0b4650',
        white:  '#fefdfc'
    };

    var VOXXY_BADGE_LOGO = 'https://cdn.jsdelivr.net/gh/VoxxyCreativeLab/cdn-beexy-consent@1.x/assets/voxxy-badge-logo.svg';
    var VOXXY_URL = 'https://voxxycreativelab.com';
    var isAgency = (window.beexyConsentAgencyLogoUrl !== undefined);

    /* Cookie database tier (BACKLOG #2, v1.4.0). Pro+ field. Basic strips
       cookieDeclarationsGroup so window.beexyConsentCookieDatabaseTier is undefined
       on Basic → falls through to 'small'. Defensive normalize to one of the
       three valid values. */
    var cookieDatabaseTier = window.beexyConsentCookieDatabaseTier || 'small';
    if (['small', 'medium', 'large'].indexOf(cookieDatabaseTier) === -1) {
        cookieDatabaseTier = 'small';
    }

    /* ═══════════════════════════════════════════════
       ROOT DOMAIN COMPUTATION (cross-subdomain consent)
       ═══════════════════════════════════════════════ */

    /* Curated multi-part TLD set (~50 entries), covers Voxxy client geographies.
       For unknown TLDs, computeRootDomain falls back to last-2-labels.
       Operators on edge platforms (*.pages.dev, etc.) use beexyConsentRootDomainOverride. */
    var MULTI_PART_TLDS = {
        // Tier A, core
        'co.uk': 1, 'org.uk': 1, 'ac.uk': 1, 'gov.uk': 1, 'me.uk': 1,
        'com.au': 1, 'net.au': 1, 'org.au': 1, 'edu.au': 1, 'gov.au': 1,
        'co.nz': 1, 'org.nz': 1, 'net.nz': 1,
        'co.za': 1, 'org.za': 1, 'net.za': 1, 'ac.za': 1,
        'com.br': 1, 'org.br': 1, 'net.br': 1,
        'com.mx': 1, 'org.mx': 1,
        'co.in': 1, 'net.in': 1, 'org.in': 1,
        // Tier B, Asia-Pacific commerce + EU/Eastern Europe
        'co.jp': 1, 'ne.jp': 1, 'or.jp': 1, 'ac.jp': 1,
        'co.kr': 1, 'or.kr': 1, 'ne.kr': 1,
        'com.hk': 1, 'org.hk': 1,
        'com.tw': 1, 'org.tw': 1,
        'com.cn': 1, 'net.cn': 1, 'org.cn': 1,
        'com.sg': 1, 'org.sg': 1,
        'com.my': 1, 'org.my': 1,
        'com.tr': 1, 'net.tr': 1,
        'com.ar': 1, 'org.ar': 1,
        'com.ph': 1, 'org.ph': 1,
        'com.pl': 1, 'com.ua': 1
    };

    var DNS_REGEX = /^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
    var IPV4_REGEX = /^\d+\.\d+\.\d+\.\d+$/;

    function computeRootDomain(hostname, override) {
        // Override takes priority. Empty / falsy override falls through to auto-detect.
        if (override) {
            var cleaned = override.replace(/^\./, '').toLowerCase();
            if (DNS_REGEX.test(cleaned)) {
                return '.' + cleaned;
            }
            // Invalid override: fall through to auto-detect.
        }

        if (!hostname) return null;

        var h = String(hostname).toLowerCase();

        // Strip a single trailing dot (DNS-canonical form).
        if (h.charAt(h.length - 1) === '.') h = h.slice(0, -1);

        // Guard 1: IPv4 literal.
        if (IPV4_REGEX.test(h)) return null;

        // Guard 2: IPv6 (brackets or colons).
        if (h.indexOf(':') !== -1 || h.charAt(0) === '[') return null;

        // Guard 3: localhost / *.localhost. Anchored suffix test, NOT
        // `indexOf('.localhost') === h.length - 10`, which false-positived on ANY
        // 9-char hostname (indexOf -1 === 9 - 10) and nulled bare apex domains
        // like brand.com (HD-0003-14 regression; see computeRootDomain.test.js).
        if (h === 'localhost' || /\.localhost$/.test(h)) return null;

        // Guard 4: single-label (no dot).
        if (h.indexOf('.') === -1) return null;

        var labels = h.split('.');

        // Try last 2 labels as a multi-part TLD key.
        if (labels.length >= 3) {
            var lastTwo = labels.slice(-2).join('.');
            if (MULTI_PART_TLDS[lastTwo]) {
                return '.' + labels.slice(-3).join('.');
            }
        }

        // Default: last 2 labels.
        return '.' + labels.slice(-2).join('.');
    }

    var ROOT_DOMAIN = computeRootDomain(location.hostname, window.beexyConsentRootDomainOverride || '');

    /* ═══════════════════════════════════════════════
       REFERRER HANDOVER AND RELOAD FLAG (1.15.0, backlog 82)
       Built per: docs/superpowers/plans/2026-11-13-referrer-handover-build.md
       Beexy Identity reads _bx_reload_ref (the outside site the visit came
       from) and _bx_reload (the consent reload) on its loader request, and on
       every page that request goes out before this script runs: the request
       loads the container that loads the banner. So, where Identity runs, a
       handover found here has been read and is removed at once; on a page
       without Identity's loader it stays for the next page that has it (code
       review, 2026-11-14). A reload flag found here is removed
       when the visitor leaves this page (pagehide, which also fires on entry
       to the back/forward cache; never unload). Transport reads the flag later
       on the page and deletes it too. The 5-minute life is the backstop when
       pagehide does not fire (mobile). Helpers are logic-identical to
       test/unit/reloadRef.fixture.js (mirror changes in the same commit).
       ═══════════════════════════════════════════════ */
    var RELOAD_REF_COOKIE = '_bx_reload_ref';
    var RELOAD_REF_DAYS = 30 / 1440;
    var RELOAD_FLAG_COOKIE = '_bx_reload';
    var RELOAD_FLAG_DAYS = 5 / 1440;

    function onPageHideReloadFlag() {
        window.removeEventListener('pagehide', onPageHideReloadFlag);
        setCookie(RELOAD_FLAG_COOKIE, '', -1);
    }

    if (isIdentityPresent() && readCookie(RELOAD_REF_COOKIE) !== null) {
        setCookie(RELOAD_REF_COOKIE, '', -1);
    }
    if (readCookie(RELOAD_FLAG_COOKIE) !== null) {
        window.addEventListener('pagehide', onPageHideReloadFlag);
    }

    function siteHost(h) {
        var lower = String(h).toLowerCase();
        return lower.indexOf('www.') === 0 ? lower.substring(4) : lower;
    }

    function isOwnSite(refHost, pageHost) {
        if (!refHost || !pageHost) return false;
        var r = siteHost(refHost);
        var p = siteHost(pageHost);
        if (r === p) return true;
        if (r.length > p.length && r.substring(r.length - p.length - 1) === '.' + p) return true;
        if (p.length > r.length && p.substring(p.length - r.length - 1) === '.' + r) return true;
        return false;
    }

    function reloadRefValue(referrer, pageHost) {
        if (!referrer) return '';
        var u;
        try { u = new URL(referrer); } catch (e) { return ''; }
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
        if (!u.hostname || isOwnSite(u.hostname, pageHost)) return '';
        return base64urlEncode(originAndPath(u));
    }

    function shouldWriteReloadRef(permissions, identityPresent) {
        return !!permissions && permissions.analytics === true && identityPresent === true;
    }

    function shouldWriteReloadFlag(permissions) {
        return !!permissions && (permissions.analytics === true || permissions.marketing === true);
    }

    function isIdentityPresent() {
        return typeof window.BeexyLoader !== 'undefined';
    }

    /* After a consent write that can turn statistics on (the visitor's choice,
       the public updateConsent call, the opt-out region default, the no-banner
       auto-grant): write the handover where Identity runs, or remove it when
       statistics ends up off. Not called by the cross-domain handoff: Identity
       reads that first page through its own token. */
    function syncReloadRef(permissions) {
        if (shouldWriteReloadRef(permissions, isIdentityPresent())) {
            var value = reloadRefValue(document.referrer, location.hostname);
            if (value) setCookie(RELOAD_REF_COOKIE, value, RELOAD_REF_DAYS);
        } else if (!permissions || permissions.analytics !== true) {
            if (readCookie(RELOAD_REF_COOKIE) !== null) setCookie(RELOAD_REF_COOKIE, '', -1);
        }
    }

    /* ═══════════════════════════════════════════════
       PRIVACY-PAGE DETECTION (BACKLOG #13)
       Pure function. Byte-identical companion lives in
       test/unit/isOnPrivacyPage.fixture.js. Keep them in sync.
       Returns true when the current page URL matches the configured
       privacyUrl (case-insensitive path, trailing slash stripped,
       query and fragment ignored). Hostname is compared only when
       privacyUrl is absolute; relative privacyUrl values are
       host-agnostic. Unsupported schemes (mailto:, tel:, javascript:)
       always return false.
       ═══════════════════════════════════════════════ */

    var PRIVACY_ABSOLUTE_REGEX = /^https?:\/\//i;
    var PRIVACY_OTHER_SCHEME_REGEX = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

    function isOnPrivacyPage(currentHref, privacyUrlConfig) {
        if (!currentHref || !privacyUrlConfig) return false;

        var currentStr = String(currentHref).trim();
        var privacyStr = String(privacyUrlConfig).trim();
        if (!currentStr || !privacyStr) return false;

        // Reject unsupported schemes (mailto:, tel:, javascript:, etc.).
        if (PRIVACY_OTHER_SCHEME_REGEX.test(privacyStr) && !PRIVACY_ABSOLUTE_REGEX.test(privacyStr)) {
            return false;
        }

        var current;
        try {
            current = new URL(currentStr);
        } catch (e) {
            return false;
        }

        var privacyIsAbsolute = PRIVACY_ABSOLUTE_REGEX.test(privacyStr);
        var privacy;
        try {
            if (privacyIsAbsolute) {
                privacy = new URL(privacyStr);
            } else {
                privacy = new URL(privacyStr, current.origin);
            }
        } catch (e) {
            return false;
        }

        if (privacyIsAbsolute) {
            if (privacy.hostname.toLowerCase() !== current.hostname.toLowerCase()) {
                return false;
            }
        }

        return normalizePrivacyPath(current.pathname) === normalizePrivacyPath(privacy.pathname);
    }

    function normalizePrivacyPath(p) {
        var s = String(p == null ? '/' : p).toLowerCase();
        try {
            s = decodeURIComponent(s);
        } catch (e) {
            // Leave as-is on decode failure.
        }
        if (s.length > 1 && s.charAt(s.length - 1) === '/') {
            s = s.slice(0, -1);
        }
        return s;
    }

    /* sanitizeFamily | CSS-injection-safe font-family name sanitizer.
       Restricts to [A-Za-z0-9 \-\.]; on any invalid input or character,
       returns '' so the caller can apply its own default. Byte-identical
       to test/unit/sanitizeFamily.fixture.js. */
    var FAMILY_REGEX = /^[A-Za-z0-9 \-\.]+$/;

    function sanitizeFamily(value) {
        if (typeof value !== 'string') return '';
        var trimmed = value.replace(/^\s+|\s+$/g, '');
        if (!trimmed) return '';
        if (!FAMILY_REGEX.test(trimmed)) return '';
        return trimmed;
    }

    /* resolveFontStack | the banner's CSS font-family value.
       With a font URL: the named family (Plus Jakarta Sans when empty) before
       the fallbacks, as since 1.2.1. Without one (since 1.17.2): a named
       family, such as Arial, before the system stack, so a font installed on
       visitors' devices needs no stylesheet; no name gives the system stack.
       The name passes sanitizeFamily() first. Byte-identical to
       test/unit/resolveFontStack.fixture.js (indentation aside). */
    function resolveFontStack(fontUrl, fontFamily) {
        var family = sanitizeFamily(fontFamily);
        var systemStack = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
        if (fontUrl) {
            return '"' + (family || 'Plus Jakarta Sans') + '", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
        }
        if (family) return '"' + family + '", ' + systemStack;
        return systemStack;
    }

    /* cleanUrl | strips invisible characters (zero-width spaces, BOM, NBSP,
       control chars) from URL fields before they are injected into HTML
       src/href or CSS url(). Editors like Google Docs insert U+200B at URL
       line-wrap points; a stray one makes an absolute URL resolve relative
       and 404. Global strip removes the char wherever it sits (leading or
       mid-path), then trims. Byte-identical to test/unit/cleanUrl.fixture.js. */
    function cleanUrl(value) {
        return String(value || '')
            .replace(/[\u200B-\u200D\u2060\uFEFF\u00A0]/g, '')
            .replace(/[\u0000-\u001F\u007F]/g, '')
            .trim();
    }

    /* originAndPath | minimise a location to scheme + host + path for the
       consent-log pageUrl: drops the query string (gclid / gbraid / wbraid /
       fbclid / msclkid + UTMs + any query PII) and the hash. Data
       minimisation (GDPR Art. 5(1)(c)): the page identity is the consent
       proof context, ad-click identifiers are not. ES5-safe (no reliance on
       location.origin). Logic-identical to test/unit/originAndPath.fixture.js
       (mirror changes in the same commit). */
    function originAndPath(loc) {
        return loc.protocol + '//' + loc.host + loc.pathname;
    }

    /* ═══════════════════════════════════════════════
       I18N HELPERS (WS4) | byte-identical to scripts/i18n.js
       pidOf: stable id for an English cookie purpose (FNV-1a 32-bit over the
       trimmed string -> 8 hex chars). Computed identically at build time so the
       cookie-purposes/{tier}/{lang}.json lookups always match.
       localizeDuration: render a duration ("30 days" / "Session") in-language
       from a lexicon, English fallback for anything unparseable.
       ═══════════════════════════════════════════════ */
    function pidOf(purpose) {
        var str = String(purpose == null ? '' : purpose).trim();
        if (!str) return '';
        var h = 0x811c9dc5;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return ('0000000' + h.toString(16)).slice(-8);
    }

    var DURATION_UNIT_ALIASES = {
        second: 'second', seconds: 'second', sec: 'second', secs: 'second',
        minute: 'minute', minutes: 'minute', min: 'minute', mins: 'minute',
        hour: 'hour', hours: 'hour', hr: 'hour', hrs: 'hour',
        day: 'day', days: 'day',
        week: 'week', weeks: 'week',
        month: 'month', months: 'month',
        year: 'year', years: 'year'
    };

    function parseDuration(str) {
        var s = String(str == null ? '' : str).trim();
        var m = s.match(/^(\d+)\s+([A-Za-z]+)$/);
        if (!m) return null;
        var unit = DURATION_UNIT_ALIASES[m[2].toLowerCase()];
        if (!unit) return null;
        return { n: parseInt(m[1], 10), unit: unit };
    }

    function localizeDuration(str, lex) {
        var original = String(str == null ? '' : str);
        if (!lex || typeof lex !== 'object') return original;
        var parsed = parseDuration(original);
        if (parsed) {
            var units = lex.units || {};
            var u = units[parsed.unit];
            if (u) {
                var word = (parsed.n === 1) ? (u.one || u.other) : (u.other || u.one);
                if (word) return parsed.n + ' ' + word;
            }
            return original;
        }
        var keywords = lex.keywords || {};
        var key = original.trim().toLowerCase();
        if (Object.prototype.hasOwnProperty.call(keywords, key) && keywords[key]) {
            return keywords[key];
        }
        return original;
    }

    /* Kept-alive lifetime display (1.15.0). Built per:
       docs/superpowers/plans/2026-11-13-referrer-handover-build.md
       Days in a duration the banner can read; null for "Unknown", "Varies",
       "Session". Where Beexy Identity runs, a cookie it keeps alive shows the
       longer of its row and keepDays (an unreadable row shows keepDays).
       Logic-identical to test/unit/keptAliveDuration.fixture.js. */
    var IDENTITY_KEEP_DAYS_DEFAULT = 390;

    function durationDays(str) {
        var p = parseDuration(str);
        if (!p) return null;
        var perUnit = { second: 1 / 86400, minute: 1 / 1440, hour: 1 / 24, day: 1, week: 7, month: 365 / 12, year: 365 };
        return p.n * perUnit[p.unit];
    }

    function keptAliveDuration(duration, isKeptAlive, identityPresent, keepDays) {
        if (identityPresent !== true || isKeptAlive !== true) return duration;
        var days = durationDays(duration);
        if (days !== null && days >= keepDays) return duration;
        return keepDays + ' days';
    }

    var EN_DURATION_LEX = {
        units: {
            second: { one: 'second', other: 'seconds' },
            minute: { one: 'minute', other: 'minutes' },
            hour: { one: 'hour', other: 'hours' },
            day: { one: 'day', other: 'days' },
            week: { one: 'week', other: 'weeks' },
            month: { one: 'month', other: 'months' },
            year: { one: 'year', other: 'years' }
        },
        keywords: {
            'session': 'Session', 'sessions': 'Session', 'session cookie': 'Session',
            'persistent': 'Persistent', 'permanent': 'Permanent', 'forever': 'Permanent',
            'unlimited': 'Unlimited', 'no expiration': 'No expiration',
            'local storage': 'Local storage', 'various': 'Various',
            'varies': 'Varies', 'unknown': 'Unknown'
        }
    };

    /* In-memory translated-purpose map for the resolved language: { pid: translated }.
       null until loadCookiePurposes resolves on first Details open. */
    var purposeTranslations = null;
    var purposesRequested = false;

    var PURPOSES_CDN_BASE = 'https://cdn.jsdelivr.net/gh/VoxxyCreativeLab/cdn-beexy-consent@1.x/cookie-purposes/';

    function getDurationLex() {
        var texts = (globalConfig && globalConfig.texts) || {};
        if (resolvedLang !== 'en' && texts[resolvedLang] && texts[resolvedLang].duration) {
            return texts[resolvedLang].duration;
        }
        return EN_DURATION_LEX;
    }

    /* ═══════════════════════════════════════════════
       COOKIE SCOPE LOG
       logScopeDecision runs once at script init. logMigration reports the
       one-time upgrade of an older consent record (upgradeConsentRecord,
       1.16.0), which also deletes any host-only copy of both cookies.
       ═══════════════════════════════════════════════ */

    function logScopeDecision(scope, source) {
        if (window.beexyConsentEnableDebugLogging) {
            console.log('[Beexy Consent] Cookie scope: ' + scope + ' (' + source + ')');
        }
    }

    function logMigration(name) {
        if (window.beexyConsentEnableDebugLogging) {
            console.log('[Beexy Consent] Upgrade: added exp and dom to ' + name + (ROOT_DOMAIN ? ', deleted host-only copies' : ''));
        }
    }

    /* Log scope decision once on init. */
    if (ROOT_DOMAIN) {
        logScopeDecision('root domain ' + ROOT_DOMAIN, window.beexyConsentRootDomainOverride ? 'override' : 'auto-detected');
    } else {
        logScopeDecision('host-only', 'localhost / IP / single-label / unknown');
    }


    var cfg = {
        /* COOKIE SCHEMA VERSION (load-bearing). NEVER bump for a release.
           Written into every consent cookie at line ~562 and checked on
           read at line ~948 (parsed.version !== cfg.version causes the
           cookie to be treated as invalid and the user re-prompted).
           Bumping this to '2' invalidates every existing consent cookie
           across every live client install and forces a global re-consent
           event. Use BANNER_VERSION at the top of this file for release
           identifiers. See CLAUDE.md Rule 10. */
        version: '1',
        cookieName: CONSENT_COOKIE_NAME,
        bannerId: 'beexyConsentBanner',
        overlayId: 'beexyConsentOverlay',
        widgetId: 'beexyConsentWidget',
        containerId: 'beexyConsentContainer',
        region: 'unknown',
        privacyPolicyUrl: window.beexyConsentPrivacyUrl || '',
        /* BACKLOG #13: privacy-page suppression (Pro+ only).
           Explicit === true gating so Free tier (no var injected) reads
           undefined and resolves to false (feature off). The template's
           defaultValue:true in Pro+ drives default-on behavior; Free's
           missing var drives default-off. */
        suppressOnPrivacyPage: window.beexyConsentSuppressOnPrivacyPage === true,
        /* Reload-on-consent (Pro+ only, v1.6.0). Strict === true so Basic
           (no var injected) reads undefined and resolves to false. */
        reloadOnConsent: window.beexyConsentReloadOnConsent === true,
        /* Multi-domain consent handoff (HD-0003-14, Pro+). Strict === true so
           Basic / an un-injected var resolves to false: feature off, and the
           whole handoff pre-step is skipped (byte-identical to 1.12.0). Default
           OFF (D-A1-1) pending the DPA / Art. 7 sign-off (design section 10). */
        crossDomainHandoff: window.beexyConsentCrossDomainHandoff === true,
        /* Region cookie phone use (backlog 70, Pro and Agency). Strict === true
           so Basic / an un-injected var resolves to false: no phone sentence in
           the cookie table (the region cookie keeps its one stated purpose). */
        regionCookiePhoneUse: window.beexyConsentRegionCookiePhoneUse === true,
        dataController: window.beexyConsentDataController || '',
        /* Hide the About-tab data-controller sentence for parties who are not
           the controller (e.g. an agency that only logs consent and does not
           operate the site). Strict === true so an un-injected var (Basic tier
           / a config predating the toggle) reads undefined -> false -> the line
           stays shown (backward-compatible). Toggle lives in the template's
           Consent Logging group, next to the data-controller name field. */
        hideDataController: window.beexyConsentHideDataController === true,
        logoUrl: cleanUrl(window.beexyConsentLogoUrl),
        fontUrl: window.beexyConsentFontUrl || '',
        fontFamily: window.beexyConsentFontFamily || '',
        logEndpoint: window.beexyConsentLogEndpoint || '',
        /* Sheet-log the on-load 'expired' re-prompt? Default OFF (strict
           === true so an un-injected var reads undefined -> false). 'expired'
           is a system re-prompt trigger, not a consent decision
           (explicitConsent=false), so it is not required for Art. 7 proof and
           only inflates the log; opt in for expiry telemetry. The dataLayer
           'expired' event is unaffected either way. See
           docs/references/consent-log-schema.md. */
        logExpired: window.beexyConsentLogExpired === true,
        primaryColor: window.beexyConsentPrimaryColor || '#0b4650',
        // accentColor removed, button text is auto-computed from primary luminance
        bgColor: window.beexyConsentBgColor || '#f9f7f2',
        textColor: window.beexyConsentTextColor || '#0b4650',
        showOverlay: !window.beexyConsentDisableOverlay,
        buttonStyle: window.beexyConsentButtonStyle || 'filled',
        buttonTextColor: window.beexyConsentButtonTextColor || '#e6ff2b',
        borderWidth: window.beexyConsentBorderWidth || '2px',
        cornerStyle: window.beexyConsentCornerStyle || 'rounded',
        surfaceIntensity: window.beexyConsentSurfaceIntensity || 'auto',
        widgetPosition: window.beexyConsentWidgetPosition || 'left',
        widgetLogoUrl: cleanUrl(window.beexyConsentWidgetLogoUrl),
        widgetBgColor: window.beexyConsentWidgetBgColor || '#0b4650',
        widgetContentColor: window.beexyConsentWidgetContentColor || '#e6ff2b',
        /* Banner design choices (1.17.0). Raw values: the helpers treat a
           missing or unknown value as today's look. Built per:
           docs/superpowers/plans/2026-12-09-banner-design-choices-build.md */
        widgetColorMode: window.beexyConsentWidgetColorMode,
        knobColor: window.beexyConsentKnobColor,
        overlayColor: window.beexyConsentOverlayColor,
        buttonTextUppercase: window.beexyConsentButtonTextUppercase === true,
        /* Allow all position and the Customize look (backlog 111), read strictly: anything
           but the one non-default value keeps the layout every site has. Built per:
           docs/superpowers/plans/2026-12-18-allow-all-position-build.md */
        allowAllPosition: window.beexyConsentAllowAllPosition === 'left' ? 'left' : 'right',
        customizeButtonStyle: window.beexyConsentCustomizeButtonStyle === 'outline' ? 'outline' : 'same',
        agencyLogoUrl: cleanUrl(window.beexyConsentAgencyLogoUrl),
        agencyUrl: cleanUrl(window.beexyConsentAgencyUrl),
        badgeLogoUrl: cleanUrl(window.beexyConsentBadgeLogoUrl)
    };

    /* ═══════════════════════════════════════════════
       BANNER DENSITY (BACKLOG #14, v1.3.0)
       Three presets. 19 tokens scale together (banner width
       plus 18 spacing/font/dimension tokens). Undefined or
       unknown density falls through to spacious (D10 contract,
       preserves existing Pro+ visuals on upgrade). Free tier
       strips the GTM field via brandingGroup removal, so its
       data.bannerDensity is undefined -> spacious.
       Mobile @media block (max-width: 600px) overrides these
       so density is desktop-only by design.
       Px values are final per the 2026-05-11/15 design pass;
       see docs/superpowers/specs/2026-05-11-banner-density.md.
       ═══════════════════════════════════════════════ */
    var bannerDensity = window.beexyConsentBannerDensity;
    var mobileBannerDensity = window.beexyConsentMobileBannerDensity;

    var densityTokens = {
        compact: {
            'banner-width': '800px',
            'pad-y': '17px', 'pad-x': '26px', 'pad-y-sm': '11px', 'pad-x-sm': '15px',
            'title-size': '18px', 'title-mb': '9px',
            'body-size': '13px', 'body-lh': '1.52',
            'tab-margin-y': '13px', 'tab-margin-x': '26px', 'tab-pad': '4px', 'tab-gap': '4px',
            'tab-btn-pad-y': '7px', 'tab-btn-pad-x': '11px',
            'cat-mb': '7px',
            'action-pad-t': '13px', 'action-pad-b': '18px', 'action-gap': '7px',
            'btn-pad-y': '10px', 'btn-pad-x': '19px', 'btn-size': '13px',
            'logo-h': '28px', 'badge-h': '17px', 'content-mh': '385px'
        },
        standard: {
            'banner-width': '850px',
            'pad-y': '21px', 'pad-x': '27px', 'pad-y-sm': '14px', 'pad-x-sm': '17px',
            'title-size': '20px', 'title-mb': '11px',
            'body-size': '14px', 'body-lh': '1.61',
            'tab-margin-y': '17px', 'tab-margin-x': '27px', 'tab-pad': '4px', 'tab-gap': '4px',
            'tab-btn-pad-y': '9px', 'tab-btn-pad-x': '13px',
            'cat-mb': '9px',
            'action-pad-t': '17px', 'action-pad-b': '23px', 'action-gap': '9px',
            'btn-pad-y': '12px', 'btn-pad-x': '21px', 'btn-size': '14px',
            'logo-h': '32px', 'badge-h': '19px', 'content-mh': '415px'
        },
        spacious: {
            'banner-width': '900px',
            'pad-y': '24px', 'pad-x': '28px', 'pad-y-sm': '16px', 'pad-x-sm': '18px',
            'title-size': '22px', 'title-mb': '12px',
            'body-size': '14px', 'body-lh': '1.7',
            'tab-margin-y': '20px', 'tab-margin-x': '28px', 'tab-pad': '4px', 'tab-gap': '4px',
            'tab-btn-pad-y': '10px', 'tab-btn-pad-x': '14px',
            'cat-mb': '10px',
            'action-pad-t': '20px', 'action-pad-b': '28px', 'action-gap': '10px',
            'btn-pad-y': '14px', 'btn-pad-x': '22px', 'btn-size': '14px',
            'logo-h': '36px', 'badge-h': '20px', 'content-mh': '445px'
        }
    };

    /* Mobile density tokens (BACKLOG #17, v1.5.0). 19 mobile-specific
       tokens that apply inside @media (max-width: 600px). Spacious
       values equal the pre-v1.5.0 mobile rendering where mapped;
       five previously-inherited rules (.header pad-y, .content pad-y,
       .tabs margin-top, .tab padding x/y) intentionally tighten by
       2-3px per spec table. Undefined / unknown mobileDensity falls
       through to spacious (D10 contract). Applied to the same banner
       shell element as the desktop tokens via setProperty('--beexy-
       consent-md-<key>', value). Landscape emergency block (@media
       max-height: 500px) is NOT density-aware. */
    var mobileDensityTokens = {
        compact: {
            'shell-margin': '8px',
            'pad-y': '14px', 'pad-x': '16px', 'pad-b-actions': '18px',
            'title-size': '14px', 'title-mb': '6px',
            'body-size': '13px', 'body-lh': '1.45',
            'tab-margin-y': '12px', 'tab-margin-x': '16px',
            'tab-btn-pad-y': '8px', 'tab-btn-pad-x': '8px', 'tab-btn-size': '11px',
            'action-gap': '8px',
            'btn-pad-y': '12px', 'btn-pad-x': '18px', 'btn-size': '13px',
            'logo-h': '24px', 'badge-h': '14px'
        },
        standard: {
            'shell-margin': '8px',
            'pad-y': '18px', 'pad-x': '20px', 'pad-b-actions': '21px',
            'title-size': '17px', 'title-mb': '9px',
            'body-size': '13px', 'body-lh': '1.55',
            'tab-margin-y': '14px', 'tab-margin-x': '20px',
            'tab-btn-pad-y': '9px', 'tab-btn-pad-x': '10px', 'tab-btn-size': '12px',
            'action-gap': '9px',
            'btn-pad-y': '14px', 'btn-pad-x': '20px', 'btn-size': '14px',
            'logo-h': '27px', 'badge-h': '15px'
        },
        spacious: {
            'shell-margin': '8px',
            'pad-y': '21px', 'pad-x': '20px', 'pad-b-actions': '24px',
            'title-size': '20px', 'title-mb': '12px',
            'body-size': '14px', 'body-lh': '1.7',
            'tab-margin-y': '17px', 'tab-margin-x': '20px',
            'tab-btn-pad-y': '11px', 'tab-btn-pad-x': '12px', 'tab-btn-size': '12px',
            'action-gap': '10px',
            'btn-pad-y': '16px', 'btn-pad-x': '22px', 'btn-size': '15px',
            'logo-h': '30px', 'badge-h': '16px'
        }
    };

    /* Apply selected desktop AND mobile density preset tokens to the banner
       container. Called once after the container is appended to the DOM.
       Iterates each matching tokens object and calls setProperty for each
       --beexy-consent-d-* (desktop, active above 600px) and
       --beexy-consent-md-* (mobile, active inside @media max-width: 600px)
       custom property; descendants inherit via cascade. Undefined / unknown
       density of either kind falls through to spacious. v1.5.0+. */
    function applyDensity(el, density, mobileDensity) {
        var tokens = densityTokens[density] || densityTokens.spacious;
        for (var key in tokens) {
            if (Object.prototype.hasOwnProperty.call(tokens, key)) {
                el.style.setProperty('--beexy-consent-d-' + key, tokens[key]);
            }
        }
        var mobileTokens = mobileDensityTokens[mobileDensity] || mobileDensityTokens.spacious;
        for (var mKey in mobileTokens) {
            if (Object.prototype.hasOwnProperty.call(mobileTokens, mKey)) {
                el.style.setProperty('--beexy-consent-md-' + mKey, mobileTokens[mKey]);
            }
        }
        if (window.beexyConsentEnableDebugLogging) {
            console.log(
                '[Beexy Consent] Banner density: ' + (density || 'undefined -> spacious') +
                ' / mobile: ' + (mobileDensity || 'undefined -> spacious')
            );
        }
    }

    /* Auto-included in Necessary: banner's own cookies. The cookie table does
       not show the duration values below for these two rows: it states their
       real durations from the region's consent lifetime at render time
       (backlog 70, buildCookieTableHTML). */
    var AUTO_NECESSARY_COOKIES = [
        { name: 'beexy_consent', category: 'necessary', provider: 'Beexy Consent', duration: '1 year', purpose: 'Stores your cookie consent preferences', purposeKey: 'selfCookies.beexy_consent' },
        { name: 'beexy_geo', category: 'necessary', provider: 'Beexy Consent', duration: '30 days', purpose: 'Remembers your detected region, so the right consent rules apply.', purposeKey: 'selfCookies.beexy_geo' }
    ];
    var customCookies = window.beexyConsentCustomCookies || [];
    /* Two-layer detection model (BACKLOG #2 v1.4.0):
       - actualMatchedCookies: cookies present in document.cookie that match
         an entry in the loaded knownCookies database. Full-coverage path -
         every cookie on the page gets metadata if its name matches any
         service in the active tier database (Small / Medium / Large).
       - predictedCookies: cookies surfaced because their parent service's
         script-presence signal (scriptGlobal / scriptSrc) matched. Provides
         pre-consent transparency for the 44 curated services that carry
         detection signals; new OCD-only services in Medium / Large land
         here only when their cookie names actually appear.
       getCookiesForCategory() merges both layers with de-dupe by name. */
    var actualMatchedCookies = [];
    var predictedCookies = [];
    /* Cookies present on the page that are not in knownCookies,
       customCookies, or the banner's own. Populated once on
       init after detectKnownServices() runs. See BACKLOG #21. */
    var unknownCookies = [];

    /* ═══════════════════════════════════════════════
       FALLBACK CONFIG
       Used only when remote config fails to load AND
       no inline config (window.beexyConsentConfig) is provided.
       Opt-in only (strictest/safest).
       ═══════════════════════════════════════════════ */

    var FALLBACK_CONFIG = {
        configVersion: '2.0.0',
        consentMode: { waitForUpdate: 500 },
        regions: {},
        models: {
            'opt-in': {
                defaults: { necessary: true, preferences: false, analytics: false, marketing: false },
                requireExplicit: true,
                honorGpc: false,
                showCloseButton: false,
                showBanner: true,
                buttonConfig: 'full'
            },
            'none': {
                defaults: { necessary: true, preferences: true, analytics: true, marketing: true },
                requireExplicit: false,
                honorGpc: false,
                showCloseButton: false,
                showBanner: false,
                buttonConfig: 'none'
            }
        },
        fallbackModel: 'opt-in',
        languages: ['en'],
        expiry: { 'default': 365, regions: {} },
        categories: [
            { key: 'necessary', alwaysOn: true, consentTypes: ['security_storage'] },
            { key: 'preferences', alwaysOn: false, consentTypes: ['functionality_storage', 'personalization_storage'] },
            { key: 'analytics', alwaysOn: false, consentTypes: ['analytics_storage'] },
            { key: 'marketing', alwaysOn: false, consentTypes: ['ad_storage', 'ad_user_data', 'ad_personalization'] }
        ],
        texts: {
            en: {
                banner: {
                    title: 'We use cookies',
                    description: 'This website uses cookies. Please choose your cookie preferences.'
                },
                tabs: { consent: 'Consent', details: 'Details', about: 'About' },
                buttons: { allowAll: 'Allow all', denyAll: 'Deny all', customize: 'Customize', allowSelection: 'Allow selection', managePreferences: 'Manage preferences' },
                about: {
                    title: 'About Cookies',
                    description: 'Cookies are small text files stored on your device.',
                    privacyLink: 'For more information, see our {link}.',
                    privacyLinkText: 'Privacy Policy',
                    controllerText: '{controller} is the data controller responsible for the processing of your personal data.',
                    perimeterText: 'Your consent applies across the following sites, which share one data controller and the same purposes: {domains}. You can review or withdraw it on any of them.'
                },
                categories: {
                    necessary: { name: 'Necessary', description: 'Required for the website to function.' },
                    preferences: { name: 'Preferences', description: 'Remember your preferences.' },
                    analytics: { name: 'Statistics', description: 'Help us understand how visitors use this website.' },
                    marketing: { name: 'Marketing', description: 'Used for ads and to measure their results.' }
                },
                closeButton: { ariaLabel: 'Dismiss' },
                widget: { ariaLabel: 'Manage cookie preferences' },
                aria: { toggleLabel: '{name} cookies', toggleLabelAlwaysOn: '{name} cookies (always active)' },
                cookieTable: { name: 'Name', purpose: 'Purpose', duration: 'Duration', provider: 'Provider' }
            }
        }
    };

    var globalConfig = FALLBACK_CONFIG;
    var resolvedLang = 'en';

    /* ═══════════════════════════════════════════════
       CONFIG LOADING
       Priority: window.beexyConsentConfig > window.beexyConsentConfigUrl > CDN
       ═══════════════════════════════════════════════ */

    var CONFIG_CDN_URL = 'https://cdn.jsdelivr.net/gh/VoxxyCreativeLab/cdn-beexy-consent@1.x/beexy-global.json';
    var LANG_CDN_BASE = 'https://cdn.jsdelivr.net/gh/VoxxyCreativeLab/cdn-beexy-consent@1.x/lang/';
    var COOKIES_TIER_CDN_BASE = 'https://cdn.jsdelivr.net/gh/VoxxyCreativeLab/cdn-beexy-consent@1.x/cookies-';
    var GEO_ENDPOINT_URL = 'https://beexy-geo.voxxycreativelab.workers.dev';
    var GEO_COOKIE_NAME = 'beexy_geo';
    var GEO_COOKIE_EXPIRY = 30; // days (before consent; synced to consent expiry after)
    var GEO_TIMEOUT_MS = 3000; // 1.16.1: the region lookup's time limit, counted from the start of the request

    /* Region cookie helpers (backlog 70).
       Built per: docs/superpowers/plans/2026-11-10-region-cookie-build.md
       Pure, logic-identical to test/unit/regionCookie.fixture.js (mirror changes
       in the same commit).
       - isKnownRegion: a stored or written region counts only when it is a real
         region code; "unknown" (a failed lookup), empty and missing do not, so a
         failed lookup can no longer pin "unknown" for the consent lifetime.
       - writesConsentOnLoad: mirrors the on-load provisional consent write in
         initializeBanner (template install, banner shows, defaults grant
         something), which also writes beexy_geo with the consent lifetime.
       - geoDurationText: beexy_geo's stated duration: two phases where nothing
         is written on load, the lifetime alone where it is.
       - regionCookiePurpose: adds the phone sentence only when the site's switch
         (regionCookiePhoneUse, Pro and Agency) is on; no space after an
         ideographic full stop (Japanese, Chinese). */
    function isKnownRegion(region) {
        return typeof region === 'string' && region !== '' && region !== 'unknown';
    }

    function writesConsentOnLoad(gtmManaged, showBanner, defaults) {
        var d = defaults || {};
        return !!gtmManaged && showBanner !== false && !!(d.preferences || d.analytics || d.marketing);
    }

    var EN_GEO_DURATION_FRAME = '{first}, then {second} after your choice';
    var EN_GEO_PHONE_SENTENCE = 'With your marketing consent, it is also used to add the country code to a phone number you enter on this site.';

    function geoDurationText(geoDays, consentDays, writesOnLoad, frame, localize) {
        var loc = (typeof localize === 'function') ? localize : function (s) { return s; };
        var full = loc(consentDays + ' days');
        if (writesOnLoad) { return full; }
        var f = (typeof frame === 'string' && frame.indexOf('{first}') !== -1 && frame.indexOf('{second}') !== -1)
            ? frame : EN_GEO_DURATION_FRAME;
        return f.replace('{first}', loc(geoDays + ' days')).replace('{second}', full);
    }

    function regionCookiePurpose(base, phoneSentence, phoneUseOn) {
        if (!(phoneUseOn && phoneSentence)) { return base; }
        var sep = (base.charAt(base.length - 1) === String.fromCharCode(0x3002)) ? '' : ' ';
        return base + sep + phoneSentence;
    }

    function loadConfig(callback) {
        if (window.beexyConsentConfig && typeof window.beexyConsentConfig === 'object') {
            globalConfig = window.beexyConsentConfig;
            callback(null);
            return;
        }

        var url = window.beexyConsentConfigUrl || CONFIG_CDN_URL;

        // Config carries region models + legal texts, so it must be CURRENT, not held
        // in jsDelivr's 7-day browser cache (max-age=604800). cache:'no-cache' forces a
        // revalidation against the edge every load: a tiny 304 when unchanged, or 200
        // with the new config within minutes of a CDN cut. Region / legal changes then
        // take effect on the visitor's next page load instead of up to 7 days later.
        // See LESSONS 2026-08-18 (config-cache propagation).
        fetch(url, { cache: 'no-cache' })
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(function (data) {
                globalConfig = data;
                callback(null);
            })
            .catch(function (err) {
                console.warn('[Beexy Consent] Config load failed (' + url + '):', err.message, ', using fallback config');
                globalConfig = FALLBACK_CONFIG;
                callback(err);
            });
    }

    /* ═══════════════════════════════════════════════
       LANGUAGE FILE LOADING
       Per-language files fetched separately from CDN.
       English is embedded in core config as fallback.
       ═══════════════════════════════════════════════ */

    function loadLanguage(lang, callback) {
        /* Base URL override hook for self-hosting and local testing.
           Mirrors window.beexyConsentCookiesTierBase. Use trailing slash:
           e.g. 'http://localhost:5500/src/config/lang/' resolves to 'nl.json'. */
        var base = window.beexyConsentLangBase || LANG_CDN_BASE;
        var url = base + lang + '.json';

        fetch(url)
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(function (data) {
                globalConfig.texts[lang] = data;
                callback();
            })
            .catch(function (err) {
                console.warn('[Beexy Consent] Language load failed (' + lang + '):', err.message, ', using English');
                resolvedLang = 'en';
                callback();
            });
    }

    /* ═══════════════════════════════════════════════
       COOKIE DATABASE TIER LOADING (BACKLOG #2, v1.4.0)
       Fetches the OCD-derived tier file (Small / Medium / Large)
       and injects into globalConfig.knownCookies. Parallel sibling
       to loadConfig + resolveRegion + loadLanguage.
       R2 guard: skipped when globalConfig.knownCookies is already
       populated (inline-config users via window.beexyConsentConfig).
       Fetch failure → empty array; consent still works; "Unknown"
       residual will catch any cookies actually on the page.
       ═══════════════════════════════════════════════ */

    function loadCookieDatabase(tier, callback) {
        /* Base URL override hook for self-hosting and local testing.
           Mirrors window.beexyConsentConfigUrl for beexy-global.json. Use trailing
           hyphen pattern: e.g. 'http://localhost:5500/src/config/cookie-database/tiers/cookies-'
           will resolve to 'cookies-small.json' / 'cookies-medium.json' etc. */
        var base = window.beexyConsentCookiesTierBase || COOKIES_TIER_CDN_BASE;
        var url = base + tier + '.json';

        fetch(url)
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(function (data) {
                /* Only overwrite if knownCookies is empty/absent. Belt-and-braces
                   for the R2 guard at the call site (inline-config path may have
                   populated knownCookies between scheduling and fetch resolution). */
                if (!globalConfig.knownCookies || globalConfig.knownCookies.length === 0) {
                    globalConfig.knownCookies = data;
                }
                callback();
            })
            .catch(function (err) {
                console.warn('[Beexy Consent] cookie-database tier "' + tier + '" (' + url + ') load failed:', err.message, '. Cookie metadata coverage will be reduced for this page load (banner remains functional).');
                callback();
            });
    }

    /* ═══════════════════════════════════════════════
       COOKIE-PURPOSE TRANSLATION LOADING (WS4)
       Lazy: fetched on FIRST Details-tab open, only when resolvedLang !== 'en'.
       Tier-sliced: cookie-purposes/{tier}/{lang}.json sized to the site's tier.
       Graceful degrade: on any failure the table keeps verbatim English purposes
       (the English cookie DB is already in memory). Mirrors loadCookieDatabase.
       ═══════════════════════════════════════════════ */
    function loadCookiePurposes(tier, lang, callback) {
        var base = window.beexyConsentPurposesBase || PURPOSES_CDN_BASE;
        var url = base + tier + '/' + lang + '.json';
        fetch(url)
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(function (data) {
                purposeTranslations = data || {};
                callback();
            })
            .catch(function (err) {
                console.warn('[Beexy Consent] cookie-purpose translations "' + tier + '/' + lang +
                    '" (' + url + ') load failed:', err.message,
                    '. Cookie purposes shown in English for this page load (banner remains functional).');
                purposeTranslations = {}; // mark resolved-but-empty so we do not retry
                callback();
            });
    }

    /* ═══════════════════════════════════════════════
       REGION RESOLUTION
       Priority: window.beexyConsentRegion > beexy_geo cookie > geo endpoint > 'unknown'
       ═══════════════════════════════════════════════ */

    /* 1.16.1: the region lookup reports back exactly once, whichever comes
       first: the answer, the failure or the time limit. Runs fn only the first
       time; returns true when it ran.
       Built per: docs/superpowers/plans/2026-12-07-consent-1.16.1-build.md */
    function settleOnce(fn) {
        var done = false;
        return function (value) {
            if (done) return false;
            done = true;
            fn(value);
            return true;
        };
    }

    function resolveRegion(callback) {
        // 1. Explicit region set (GTM template or manual)
        if (window.beexyConsentRegion) {
            cfg.region = window.beexyConsentRegion;
            callback();
            return;
        }

        // 2. Cached geo cookie (no API call needed). A stored "unknown" (an
        //    earlier failed lookup) does not count: look up again (backlog 70).
        var geoCookie = readCookie(GEO_COOKIE_NAME);
        if (isKnownRegion(geoCookie)) {
            cfg.region = geoCookie;
            callback();
            return;
        }

        // 3. Fetch from geo endpoint, at most GEO_TIMEOUT_MS (1.16.1). The region
        //    cookie is written before the report, as before 1.16.1, so the
        //    start-up's own longer write of it comes last. A late answer is
        //    ignored: no cookie, and the next page asks again. The answer and the
        //    failure are the two parts of one step, so an error in the start-up
        //    is neither swallowed nor taken for a failed lookup. A cookie write
        //    that throws still lets the banner start (code review 2026-12-07).
        var finish = settleOnce(function (region) {
            cfg.region = region;
            try {
                if (region !== 'unknown') {
                    setCookie(GEO_COOKIE_NAME, region, GEO_COOKIE_EXPIRY);
                }
            } finally {
                callback();
            }
        });
        var controller = (typeof AbortController === 'function') ? new AbortController() : null;
        var timer = setTimeout(function () {
            if (finish('unknown')) {
                if (controller) controller.abort();
                console.warn('[Beexy Consent] Geo detection took longer than ' + (GEO_TIMEOUT_MS / 1000) + ' s, defaulting to opt-in');
            }
        }, GEO_TIMEOUT_MS);
        var request = controller ? fetch(GEO_ENDPOINT_URL, { signal: controller.signal }) : fetch(GEO_ENDPOINT_URL);
        request
            .then(function (response) {
                if (!response.ok) throw new Error('HTTP ' + response.status);
                return response.json();
            })
            .then(function (data) {
                clearTimeout(timer);
                finish((data && data.region) ? data.region : 'unknown');
            }, function (err) {
                clearTimeout(timer);
                if (finish('unknown')) {
                    console.warn('[Beexy Consent] Geo detection failed:', err.message, ', defaulting to opt-in');
                }
            });
    }

    function validateConfig(config) {
        if (!config || typeof config !== 'object') return false;
        if (!config.models || typeof config.models !== 'object') return false;
        if (!config.categories || !Array.isArray(config.categories)) return false;
        if (!config.texts || typeof config.texts !== 'object') return false;
        if (!config.fallbackModel || !config.models[config.fallbackModel]) return false;
        return true;
    }

    /* ═══════════════════════════════════════════════
       LANGUAGE RESOLUTION
       Priority: beexyConsentLang > <html lang> > navigator > 'en'
       Called once after config loads.
       ═══════════════════════════════════════════════ */

    function matchLanguage(tag, available) {
        if (!tag) return null;
        var lower = tag.toLowerCase();
        // Exact match (e.g. 'zh-TW' if config has 'zh-TW')
        for (var i = 0; i < available.length; i++) {
            if (available[i].toLowerCase() === lower) return available[i];
        }
        // Primary subtag (e.g. 'pt-BR' → 'pt', 'nl-NL' → 'nl')
        var primary = lower.split('-')[0];
        for (var i = 0; i < available.length; i++) {
            if (available[i].toLowerCase() === primary) return available[i];
        }
        return null;
    }

    function resolveLanguage() {
        var available = globalConfig.languages || Object.keys(globalConfig.texts || {});

        // 1. Explicit override
        if (window.beexyConsentLang && typeof window.beexyConsentLang === 'string') {
            var explicit = matchLanguage(window.beexyConsentLang, available);
            if (explicit) return explicit;
        }

        // 2. <html lang> attribute
        var htmlLang = document.documentElement.lang;
        if (htmlLang) {
            var fromHtml = matchLanguage(htmlLang, available);
            if (fromHtml) return fromHtml;
        }

        // 3. navigator.languages (subtag matching)
        var navLangs = navigator.languages || (navigator.language ? [navigator.language] : []);
        for (var i = 0; i < navLangs.length; i++) {
            var fromNav = matchLanguage(navLangs[i], available);
            if (fromNav) return fromNav;
        }

        // 4. Default
        return 'en';
    }

    /* ═══════════════════════════════════════════════
       CONFIG HELPERS
       ═══════════════════════════════════════════════ */

    function getTextFromLang(langTexts, parts) {
        var current = langTexts;
        for (var i = 0; i < parts.length; i++) {
            if (current && typeof current === 'object') {
                current = current[parts[i]];
            } else {
                return undefined;
            }
        }
        return (typeof current === 'string') ? current : undefined;
    }

    function getText(path) {
        var texts = globalConfig.texts || {};
        var parts = path.split('.');

        // Try resolved language first
        if (resolvedLang !== 'en' && texts[resolvedLang]) {
            var result = getTextFromLang(texts[resolvedLang], parts);
            if (result !== undefined) return result;
        }

        // Fallback to English (per-key)
        var en = getTextFromLang(texts['en'] || {}, parts);
        return (en !== undefined) ? en : '';
    }

    function buildConsentModeState(permissions) {
        var state = {};
        var categories = globalConfig.categories || [];
        for (var i = 0; i < categories.length; i++) {
            var cat = categories[i];
            var granted = cat.alwaysOn || (permissions[cat.key] === true);
            var value = granted ? 'granted' : 'denied';
            var types = cat.consentTypes || [];
            for (var j = 0; j < types.length; j++) {
                state[types[j]] = value;
            }
        }
        return state;
    }

    /* ═══════════════════════════════════════════════
       REGION MODES & MAPPING (config-driven)
       ═══════════════════════════════════════════════ */

    function getModelName() {
        var regions = globalConfig.regions || {};
        return regions[cfg.region] || globalConfig.fallbackModel || 'opt-in';
    }

    function getMode() {
        var name = getModelName();
        return globalConfig.models[name] || globalConfig.models[globalConfig.fallbackModel];
    }

    function getButtonConfig() {
        var override = globalConfig.regionOverrides && globalConfig.regionOverrides[cfg.region];
        if (override && override.buttonConfig) return override.buttonConfig;
        var mode = getMode();
        return mode.buttonConfig || 'full';
    }

    function getConsentExpiry() {
        var expiry = globalConfig.expiry || {};
        var regionExpiry = expiry.regions || {};
        return regionExpiry[cfg.region] || expiry['default'] || 365;
    }

    /* ═══════════════════════════════════════════════
       GPC (GLOBAL PRIVACY CONTROL) DETECTION
       ═══════════════════════════════════════════════ */

    function isGpcEnabled() {
        return navigator.globalPrivacyControl === true;
    }

    /* computeEffectiveDefaults | pure core of getEffectiveDefaults, extracted
       for unit testing (logic-identical companion at
       test/unit/computeEffectiveDefaults.fixture.js; mirror changes in the
       same commit). Given a resolved region mode and the GPC state, returns
       the default permission set. #53. */
    function computeEffectiveDefaults(mode, gpcEnabled) {
        var d = {
            necessary: true,
            preferences: mode.defaults.preferences,
            analytics: mode.defaults.analytics,
            marketing: mode.defaults.marketing
        };
        if (mode.honorGpc && gpcEnabled) {
            d.analytics = false;
            d.marketing = false;
        }
        return d;
    }

    function getEffectiveDefaults() {
        return computeEffectiveDefaults(getMode(), isGpcEnabled());
    }

    /* ═══════════════════════════════════════════════
       GTM / GOOGLE CONSENT MODE V2
       Consent defaults are fired after config loads,
       with correct region-specific values. No
       pessimistic-then-update pattern needed.
       ═══════════════════════════════════════════════ */

    window.dataLayer = window.dataLayer || [];
    function gtag() { dataLayer.push(arguments); }
    window.gtag = window.gtag || gtag;

    /* ═══════════════════════════════════════════════
       CONSENT STATE
       ═══════════════════════════════════════════════ */

    var consentState = {
        version: cfg.version,
        explicitConsent: false,
        permissions: { necessary: true, preferences: false, analytics: false, marketing: false }
    };

    /* Focus management: track element focused before banner opened (WCAG 2.4.3) */
    var lastFocusedElement = null;

    /* ═══════════════════════════════════════════════
       COOKIE HELPERS
       ═══════════════════════════════════════════════ */

    /* isExplicitConsent | logic-identical companion to
       test/unit/isExplicitConsent.fixture.js (mirror changes in the same
       commit). True only for a real user choice; a provisional default
       write (Pixel fallback or the banner's own region default) is
       explicitConsent:false and reads as "no decision yet". #44. */
    function isExplicitConsent(parsed) {
        return !!parsed && parsed.explicitConsent === true;
    }

    function readCookie(name) {
        var nameEQ = name + '=';
        var cookies = document.cookie.split(';');
        for (var i = 0; i < cookies.length; i++) {
            var c = cookies[i];
            while (c.charAt(0) === ' ') c = c.substring(1);
            if (c.indexOf(nameEQ) === 0) {
                return decodeURIComponent(c.substring(nameEQ.length));
            }
        }
        return null;
    }

    function setCookie(name, value, days) {
        var expires = '';
        if (days) {
            var d = new Date();
            d.setTime(d.getTime() + (days * 86400000));
            expires = '; expires=' + d.toUTCString();
        }
        var secure = location.protocol === 'https:' ? '; Secure' : '';
        var domain = ROOT_DOMAIN ? '; domain=' + ROOT_DOMAIN : '';
        document.cookie = name + '=' + encodeURIComponent(value) + expires + '; path=/; SameSite=Lax' + secure + domain;
    }

    /* ─────────────────────────────────────────────
       CONSENT ID (pseudonymous "who" for the audit record)
       A random per-device id, written into the beexy_consent cookie (as
       `cid`) and echoed in every consent-log payload (as `consentId`), so a
       stored consent can be tied to its server-side audit row for GDPR
       Art. 7 proof-of-consent. Not PII, not a security token: a UUID from
       crypto.randomUUID (Math.random v4 fallback) is sufficient, and data
       minimisation (Art. 5(1)(c)) is why we log an id, never an IP or UA.
       Adding this cookie field does NOT change cfg.version, so no existing
       cookie is invalidated (CLAUDE.md Rule 10). uuidV4Fallback is the
       logic-identical companion to test/unit/consentId.fixture.js (mirror
       changes in the same commit). ───── */
    var consentId = null;

    function uuidV4Fallback() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = Math.random() * 16 | 0;
            var v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    function generateConsentId() {
        try {
            if (window.crypto && typeof window.crypto.randomUUID === 'function') {
                return window.crypto.randomUUID();
            }
        } catch (e) { /* fall through to Math.random path */ }
        return uuidV4Fallback();
    }

    /* Returns this device's consent id, minting one on first use. Reuses an
       id already stored in the cookie so the record stays stable across
       re-consent and provisional->explicit transitions. Order-independent:
       reads the cookie only when the in-memory cache is empty. */
    function getOrCreateConsentId() {
        if (consentId) return consentId;
        try {
            var raw = readCookie(cfg.cookieName);
            if (raw) {
                var parsed = JSON.parse(raw);
                if (parsed && typeof parsed.cid === 'string' && parsed.cid) {
                    consentId = parsed.cid;
                    return consentId;
                }
            }
        } catch (e) { /* unreadable/legacy cookie: mint a fresh id below */ }
        consentId = generateConsentId();
        return consentId;
    }

    /* writeProvisionalConsent(permissions) | persist a NON-explicit consent
       record reflecting the resolved region default, so downstream first-party
       readers (Webloader _bx_*, Pixel) see the region-appropriate state
       (write == measure). Only reached for granted (opt-out) defaults; opt-in
       writes nothing pre-consent. The banner still shows afterwards, because
       checkExistingConsent does not honor a non-explicit cookie, so the visitor
       can still opt out. Modeled on the "none"-model auto-grant write. #44. */
    function writeProvisionalConsent(permissions) {
        var expiry = getConsentExpiry();
        consentState.permissions = permissions;
        consentState.explicitConsent = false;
        window.beexyConsent = consentState;
        writeConsentRecord({
            cid: getOrCreateConsentId(),
            version: consentState.version,
            permissions: permissions,
            explicitConsent: false,
            timestamp: new Date().toISOString(),
            region: cfg.region,
            gpcApplied: isGpcEnabled()
        }, expiry);
        // Never store a failed lookup ("unknown") as the region (backlog 70).
        if (isKnownRegion(cfg.region)) {
            setCookie(GEO_COOKIE_NAME, cfg.region, expiry);
        }
        syncReloadRef(permissions);
    }

    /* setCookieHostOnly, used only to delete legacy host-only copies (the
       one-time upgrade and, on sites without Identity, the every-page
       write; 1.16.0). Never use in new code paths. */
    function setCookieHostOnly(name, value, days) {
        var expires = '';
        if (days) {
            var d = new Date();
            d.setTime(d.getTime() + (days * 86400000));
            expires = '; expires=' + d.toUTCString();
        }
        var secure = location.protocol === 'https:' ? '; Secure' : '';
        document.cookie = name + '=' + encodeURIComponent(value) + expires + '; path=/; SameSite=Lax' + secure;
    }

    /* isConsentExpired(payload, expiryDays, graceDays)
       Returns true if the consent payload's timestamp is older than
       (expiryDays - graceDays). Defensive: missing or unparseable
       timestamp counts as expired so the banner re-prompts rather
       than honoring an unverifiable record. See BACKLOG #8. */
    function isConsentExpired(payload, expiryDays, graceDays) {
        if (!payload || !payload.timestamp) return true;
        var written = Date.parse(payload.timestamp);
        if (isNaN(written)) return true;
        var ageMs = Date.now() - written;
        var ttlMs = (expiryDays - graceDays) * 86400000;
        return ageMs >= ttlMs;
    }

    /* ─────────────────────────────────────────────
       CONSENT RECORD: END DATE, DOMAIN, WHEN TO WRITE (1.16.0)
       Every record carries exp (when the choice ends, whole seconds since
       1970) and dom (the domain the banner writes it on, empty when
       host-only), so Beexy Identity 0.16.0+ can send it back from the server
       for exactly the time left. Where Identity's loader is on the page the
       banner writes only on a change; elsewhere it keeps writing on every
       page, with the time left. A short guard writes a new choice again when
       a late server reply puts an older one back. Design:
       docs/superpowers/specs/2026-11-20-consent-cookie-write-on-change-design.md
       Built per: docs/superpowers/plans/2026-11-20-consent-1.16.0-build.md
       withEndAndDomain, secondsLeft, upgradedRecord, shouldRefreshEveryPage
       and provisionalNeedsWrite are logic-identical to
       test/unit/consentRecordWrite.fixture.js; guardDecision to
       test/unit/consentGuard.fixture.js (mirror changes in the same commit).
       ───── */
    function withEndAndDomain(record, nowMs, days, rootDomain) {
        record.exp = Math.floor(nowMs / 1000 + days * 86400);
        record.dom = rootDomain || '';
        return record;
    }

    function secondsLeft(record, nowMs) {
        if (!record || typeof record.exp !== 'number') return 0;
        return record.exp - Math.floor(nowMs / 1000);
    }

    function upgradedRecord(record, nowMs, days, rootDomain, schemaVersion) {
        if (!record || typeof record !== 'object' || typeof record.exp === 'number') return null;
        if (record.version !== schemaVersion || typeof record.timestamp !== 'string') return null;
        var written = Date.parse(record.timestamp);
        if (isNaN(written)) return null;
        var exp = Math.floor(written / 1000 + days * 86400);
        if (exp <= Math.floor(nowMs / 1000)) return null;
        var copy = {};
        for (var k in record) {
            if (Object.prototype.hasOwnProperty.call(record, k)) { copy[k] = record[k]; }
        }
        copy.exp = exp;
        copy.dom = rootDomain || '';
        return copy;
    }

    function shouldRefreshEveryPage(identityPresent, record, nowMs) {
        return identityPresent !== true && secondsLeft(record, nowMs) > 0;
    }

    function provisionalNeedsWrite(existing, permissions, region, gpcApplied, expired) {
        if (!existing || typeof existing !== 'object' || expired === true) return true;
        var had = existing.permissions || {};
        var keys = ['necessary', 'preferences', 'analytics', 'marketing'];
        for (var i = 0; i < keys.length; i++) {
            if ((had[keys[i]] === true) !== (permissions[keys[i]] === true)) return true;
        }
        if (existing.region !== region) return true;
        return (existing.gpcApplied === true) !== (gpcApplied === true);
    }

    function guardDecision(memory, cookieRaw, nowMs, windowMs) {
        if (!memory || typeof memory !== 'object' || typeof memory.t !== 'number') return 'none';
        if (nowMs < memory.t || nowMs - memory.t > windowMs) return 'none';
        if (!cookieRaw || (memory.d !== true && cookieRaw === memory.v)) return 'none';
        var current;
        try { current = JSON.parse(cookieRaw); } catch (e) { return 'none'; }
        if (!current || typeof current.timestamp !== 'string') return 'none';
        var currentMs = Date.parse(current.timestamp);
        if (isNaN(currentMs)) return 'none';
        if (memory.d === true) return currentMs < memory.t ? 'delete' : 'none';
        var rememberedMs = Date.parse(memory.ts);
        if (isNaN(rememberedMs)) return 'none';
        return currentMs < rememberedMs ? 'rewrite' : 'none';
    }

    var LAST_WRITE_KEY = 'beexyConsentLastWrite';
    var GUARD_WINDOW_MS = 30000;
    var GUARD_CHECK_DELAYS = [1000, 2000, 5000, 10000, 20000, 29000];

    function readConsentWrite() {
        try {
            var s = window.sessionStorage.getItem(LAST_WRITE_KEY);
            return s ? JSON.parse(s) : null;
        } catch (e) { return null; }
    }

    function runConsentGuard() {
        var memory = readConsentWrite();
        var nowMs = new Date().getTime();
        var action = guardDecision(memory, readCookie(cfg.cookieName), nowMs, GUARD_WINDOW_MS);
        if (action === 'rewrite') {
            var rec;
            try { rec = JSON.parse(memory.v); } catch (e) { return false; }
            var left = secondsLeft(rec, nowMs);
            if (left <= 0) return false;
            setCookie(cfg.cookieName, memory.v, left / 86400);
            return true;
        }
        if (action === 'delete') { setCookie(cfg.cookieName, '', -1); return true; }
        return false;
    }

    function scheduleConsentGuard() {
        for (var i = 0; i < GUARD_CHECK_DELAYS.length; i++) {
            setTimeout(runConsentGuard, GUARD_CHECK_DELAYS[i]);
        }
    }

    function scheduleConsentGuardIfRecent() {
        var memory = readConsentWrite();
        var nowMs = new Date().getTime();
        if (memory && typeof memory.t === 'number' && nowMs >= memory.t && nowMs - memory.t <= GUARD_WINDOW_MS) {
            scheduleConsentGuard();
        }
    }

    function rememberConsentWrite(json, timestamp, deleted, nowMs) {
        try {
            window.sessionStorage.setItem(LAST_WRITE_KEY, JSON.stringify({ v: json, ts: timestamp, d: deleted, t: nowMs }));
        } catch (e) { return; }
        scheduleConsentGuard();
    }

    function writeConsentRecord(record, days) {
        var nowMs = new Date().getTime();
        var json = JSON.stringify(withEndAndDomain(record, nowMs, days, ROOT_DOMAIN));
        setCookie(cfg.cookieName, json, days);
        rememberConsentWrite(json, record.timestamp, false, nowMs);
    }

    function upgradeConsentRecord() {
        var raw = readCookie(cfg.cookieName);
        if (!raw) return false;
        var rec;
        try { rec = JSON.parse(raw); } catch (e) { return false; }
        var nowMs = new Date().getTime();
        var up = upgradedRecord(rec, nowMs, getConsentExpiry(), ROOT_DOMAIN, cfg.version);
        if (!up) return false;
        var upJson = JSON.stringify(up);
        setCookie(cfg.cookieName, upJson, secondsLeft(up, nowMs) / 86400);
        if (ROOT_DOMAIN) {
            setCookieHostOnly(cfg.cookieName, '', -1);
            setCookieHostOnly(GEO_COOKIE_NAME, '', -1);
        }
        logMigration(cfg.cookieName);
        return true;
    }

    function refreshConsentCookies() {
        var raw = readCookie(cfg.cookieName);
        if (!raw) return;
        var rec;
        try { rec = JSON.parse(raw); } catch (e) { return; }
        var nowMs = new Date().getTime();
        if (!shouldRefreshEveryPage(isIdentityPresent(), rec, nowMs)) return;
        var days = secondsLeft(rec, nowMs) / 86400;
        setCookie(cfg.cookieName, raw, days);
        var geo = readCookie(GEO_COOKIE_NAME);
        if (isKnownRegion(geo)) { setCookie(GEO_COOKIE_NAME, geo, days); }
        if (ROOT_DOMAIN) {
            setCookieHostOnly(cfg.cookieName, '', -1);
            setCookieHostOnly(GEO_COOKIE_NAME, '', -1);
        }
    }

    /* ═══════════════════════════════════════════════
       COLOR HELPERS
       ═══════════════════════════════════════════════ */

    /* Three-digit colors (#abc) read as #aabbcc, the way browsers read them; the
       template accepts both forms (1.17.0). Logic-identical companion in
       test/unit/hexToRgb.fixture.js; keep the two in sync. Built per:
       docs/superpowers/plans/2026-12-09-banner-design-choices-build.md */
    function hexToRgb(hex) {
        hex = hex.replace('#', '');
        if (hex.length === 3) hex = hex.charAt(0) + hex.charAt(0) + hex.charAt(1) + hex.charAt(1) + hex.charAt(2) + hex.charAt(2);
        var num = parseInt(hex, 16);
        return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }

    function getLuma(rgb) {
        return (rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722) / 255;
    }

    /* Readable colors (1.19.0, backlog 112 and 113). Each part the banner draws in a
       site color on its own background keeps that color when it reads (text 4.5 to 1,
       the Close button and the keyboard focus ring 3 to 1, at rest and on its hover
       tint), else takes the Text color, else black or white; the dimmed texts get only
       the strength they need. The formula is WCAG 2.2's; getLuma above applies its
       weights to raw values and stays for the shade and the automatic button text.
       Logic-identical companions in test/unit/readableColors.fixture.js; keep the two
       in sync. Design: docs/superpowers/specs/2026-12-21-button-contrast-design.md.
       Built per: docs/superpowers/plans/2026-12-21-button-contrast-build.md */
    function wcagLuminance(rgb) {
        var c = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
        for (var i = 0; i < 3; i++) {
            c[i] = c[i] <= 0.04045 ? c[i] / 12.92 : Math.pow((c[i] + 0.055) / 1.055, 2.4);
        }
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }

    function contrastRatio(a, b) {
        var la = wcagLuminance(a);
        var lb = wcagLuminance(b);
        return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    }

    function surfaceShade(bRgb, si) {
        var magnitudeMap = { subtle: 0.06, light: 0.12, medium: 0.20, strong: 0.30 };
        var bgLuma = getLuma(bRgb);
        var magnitude;
        if (si === 'auto' || !magnitudeMap[si]) {
            if (bgLuma > 0.85) { magnitude = 0.10; }
            else if (bgLuma > 0.6) { magnitude = 0.12; }
            else if (bgLuma > 0.3) { magnitude = 0.15; }
            else { magnitude = 0.20; }
        } else {
            magnitude = magnitudeMap[si];
        }
        if (bgLuma < 0.5) {
            return [
                Math.min(255, Math.round(bRgb[0] + (255 - bRgb[0]) * magnitude)),
                Math.min(255, Math.round(bRgb[1] + (255 - bRgb[1]) * magnitude)),
                Math.min(255, Math.round(bRgb[2] + (255 - bRgb[2]) * magnitude))
            ];
        }
        return [
            Math.max(0, Math.round(bRgb[0] * (1 - magnitude))),
            Math.max(0, Math.round(bRgb[1] * (1 - magnitude))),
            Math.max(0, Math.round(bRgb[2] * (1 - magnitude)))
        ];
    }

    function blendRgb(fg, alpha, bg) {
        return [
            Math.round(alpha * fg[0] + (1 - alpha) * bg[0]),
            Math.round(alpha * fg[1] + (1 - alpha) * bg[1]),
            Math.round(alpha * fg[2] + (1 - alpha) * bg[2])
        ];
    }

    function blackOrWhite(bgs) {
        var black = Infinity;
        var white = Infinity;
        for (var i = 0; i < bgs.length; i++) {
            black = Math.min(black, contrastRatio([0, 0, 0], bgs[i]));
            white = Math.min(white, contrastRatio([255, 255, 255], bgs[i]));
        }
        return black >= white ? [0, 0, 0] : [255, 255, 255];
    }

    function colorOn(cand, bg) {
        return cand.alpha === undefined ? cand.rgb : blendRgb(cand.rgb, cand.alpha, bg);
    }

    function lowestRatio(cand, bgs) {
        var low = Infinity;
        for (var i = 0; i < bgs.length; i++) {
            low = Math.min(low, contrastRatio(colorOn(cand, bgs[i]), bgs[i]));
        }
        return low;
    }

    function pickReadable(cands, rest, hover, min) {
        var all = hover ? rest.concat([hover]) : rest;
        var i;
        for (i = 0; i < cands.length; i++) {
            if (lowestRatio(cands[i], all) >= min) return { c: cands[i], tint: hover ? 'kept' : 'none' };
        }
        for (i = 0; i < cands.length; i++) {
            if (lowestRatio(cands[i], rest) >= min) return { c: cands[i], tint: 'dropped' };
        }
        return { c: cands[cands.length - 1], tint: 'dropped' };
    }

    function solidCandidates(site, text, rest) {
        return [
            { how: 'kept', rgb: site },
            { how: 'text', rgb: text },
            { how: 'blackOrWhite', rgb: blackOrWhite(rest) }
        ];
    }

    function dimCandidates(text, start, rest) {
        var out = [];
        for (var i = 0; ; i++) {
            var a = Math.min(1, Math.round((start + i * 0.05) * 100) / 100);
            out.push({ how: a === start ? 'kept' : 'raised', rgb: text, alpha: a });
            if (a === 1) break;
        }
        out.push({ how: 'blackOrWhite', rgb: blackOrWhite(rest) });
        return out;
    }

    function readableColors(c) {
        var parts = {};
        var B = c.bg, S = c.surface, P = c.primary, T = c.text, O = c.outline;
        function part(name, cands, rest, hover, min) {
            var r = pickReadable(cands, rest, hover, min);
            parts[name] = {
                how: r.c.how, rgb: r.c.rgb, alpha: r.c.alpha, tint: r.tint, min: min,
                site: cands[0].rgb, siteAlpha: cands[0].alpha,
                siteRatio: lowestRatio(cands[0], rest),
                ratio: lowestRatio(r.c, rest),
                hoverRatio: r.tint === 'kept' ? lowestRatio(r.c, [hover]) : null
            };
        }
        if (c.customizeRule) part('customize', solidCandidates(P, T, [B]), [B], blendRgb(P, 0.1, B), 4.5);
        if (c.secondaryRule) {
            var sec = c.buttonStyle === 'filled' ? P : O;
            part('secondary', solidCandidates(sec, T, [B]), [B], blendRgb(sec, 0.1, B), 4.5);
        }
        if (c.buttonStyle === 'outline') {
            part('outlineButtons', solidCandidates(O, T, [B]), [B], blendRgb(O, 0.15, B), 4.5);
            part('outlineActiveTab', solidCandidates(O, T, [S]), [S], null, 4.5);
        }
        part('closeX', solidCandidates(P, T, [B]), [B], null, 3);
        part('focusRing', solidCandidates(P, T, [B, S]), [B, S], null, 3);
        part('featuresLink', solidCandidates(P, T, [B]), [B], null, 4.5);
        part('textDim', dimCandidates(T, 0.7, [B]), [B], null, 4.5);
        part('tabDim', dimCandidates(T, 0.7, [S]), [S], blendRgb(P, 0.12, S), 4.5);
        part('doNotSell', dimCandidates(T, 0.55, [B]), [B], null, 4.5);
        part('badge', dimCandidates(T, 0.6, [B]), [B], null, 4.5);
        return parts;
    }

    function isHexColor(s) {
        return typeof s === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(s);
    }

    function solidCss(q, siteCss, textCss) {
        if (!q || q.how === 'kept') return siteCss;
        if (q.how === 'text') return textCss;
        return q.rgb[0] === 0 ? '#000000' : '#ffffff';
    }

    function tintCss(q, todayCss) {
        return q && q.tint === 'dropped' ? 'transparent' : todayCss;
    }

    function dimRgbaCss(q, tRgb, start) {
        if (q && q.how === 'blackOrWhite') return q.rgb[0] === 0 ? '#000000' : '#ffffff';
        return 'rgba(' + tRgb[0] + ',' + tRgb[1] + ',' + tRgb[2] + ',' + (q ? q.alpha : start) + ')';
    }

    function dimOpacityCss(q, start) {
        if (q && q.how === 'blackOrWhite') return 'color: ' + (q.rgb[0] === 0 ? '#000000' : '#ffffff') + ';opacity: 1;';
        return 'color: var(--beexy-consent-text);opacity: ' + (q ? q.alpha : start) + ';';
    }

    function readableLabel(name) {
        var labels = {
            customize: 'Customize button (outline)',
            secondary: 'Manage preferences and Deny all (second style)',
            outlineButtons: 'Buttons (Outline style)',
            outlineActiveTab: 'Active tab (Outline style)',
            closeX: 'Close button',
            focusRing: 'Keyboard focus ring',
            featuresLink: 'Features link',
            textDim: 'Texts on the Background',
            tabDim: 'Tab names and expand arrows',
            doNotSell: 'Do Not Sell or Share',
            badge: 'Privacy by badge'
        };
        return labels[name] || name;
    }

    function readableChanges(parts) {
        var out = [];
        for (var name in parts) {
            if (!Object.prototype.hasOwnProperty.call(parts, name)) continue;
            var q = parts[name];
            if (q.how === 'kept' && q.tint !== 'dropped') continue;
            var from = q.siteAlpha !== undefined
                ? 'the Text color at ' + Math.round(q.siteAlpha * 100) + '%'
                : 'rgb(' + q.site[0] + ', ' + q.site[1] + ', ' + q.site[2] + ')';
            var to = q.how === 'blackOrWhite' ? (q.rgb[0] === 0 ? 'black' : 'white')
                : q.how === 'text' ? 'the Text color'
                : q.alpha !== undefined ? 'the Text color at ' + Math.round(q.alpha * 100) + '%'
                : 'the same color';
            out.push(readableLabel(name) + ': ' + from + ' reads ' + (Math.floor(q.siteRatio * 100) / 100).toFixed(2) +
                ' to 1, needs ' + q.min + ' to 1; uses ' + to + (q.tint === 'dropped' ? ', without its hover tint' : ''));
        }
        return out;
    }

    /* Banner design choices (1.17.0): the widget colors, the "on" knob color
       and the blur layer color for each template choice. A missing or unknown
       choice gives today's look. Logic-identical companion in
       test/unit/designChoices.fixture.js; keep the two in sync. Built per:
       docs/superpowers/plans/2026-12-09-banner-design-choices-build.md */
    function widgetColorPair(mode, c) {
        if (mode === 'buttons') return [c.primary, c.btnText];
        if (mode === 'banner') return [c.bg, c.text];
        return [c.widgetBg, c.widgetContent];
    }

    function knobOnColor(choice, bg) {
        return choice === 'background' ? bg : '';
    }

    function overlayTint(choice, pRgb, tRgb, bRgb) {
        var c = choice === 'text' ? tRgb : choice === 'background' ? bRgb : pRgb;
        return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',0.4)';
    }

    /* ═══════════════════════════════════════════════
       CONSENT MODE UPDATE & EVENTS
       ═══════════════════════════════════════════════ */

    function updateConsentMode(permissions) {
        gtag('consent', 'update', buildConsentModeState(permissions));
    }

    function sendConsentEvents(type, permissions) {
        updateConsentMode(permissions);
        var allDenied = !permissions.analytics && !permissions.marketing && !permissions.preferences;
        var allGranted = permissions.analytics && permissions.marketing && permissions.preferences;
        var consentOutcome;
        if (type === 'existing') { consentOutcome = 'existing'; }
        else if (type === 'expired') { consentOutcome = 'expired'; }
        else if (type === 'auto-grant') { consentOutcome = 'auto_grant'; }
        else if (type === 'accept-all') { consentOutcome = 'granted_all'; }
        else if (type === 'deny-all') { consentOutcome = 'denied_all'; }
        else if (type === 'dnsmpi') { consentOutcome = 'do_not_sell'; }
        else if (allDenied) { consentOutcome = 'denied_all'; }
        else if (allGranted) { consentOutcome = 'granted_all'; }
        else { consentOutcome = 'partial'; }
        setTimeout(function () {
            dataLayer.push({
                'event': 'cookie_consent_update',
                'consentType': type,
                'consent_outcome': consentOutcome,
                'permissions': permissions,
                'gpcEnabled': isGpcEnabled(),
                'region': cfg.region
            });
            if (permissions.analytics) {
                dataLayer.push({ 'event': 'cookie_consent_statistics' });
            }
            if (permissions.marketing) {
                dataLayer.push({ 'event': 'cookie_consent_marketing' });
            }
            if (permissions.preferences) {
                dataLayer.push({ 'event': 'cookie_consent_preferences' });
            }
        }, 200);
    }

    /* ═══════════════════════════════════════════════
       SERVER-SIDE CONSENT LOGGING
       ═══════════════════════════════════════════════ */

    function logConsent(type, permissions, extra) {
        if (!cfg.logEndpoint) return;
        try {
            var payloadObj = {
                consentId: getOrCreateConsentId(),                             // WHO (also in cookie as `cid`)
                timestamp: new Date().toISOString(),                          // WHEN
                action: type,                                                 // HOW (mechanism)
                consentModel: getModelName(),                                 // regime: opt-in/opt-out/opt-out-gpc/none
                region: cfg.region,
                language: resolvedLang,                                       // WHAT-told (locale shown)
                permissions: permissions,                                     // the specific choices
                explicitConsent: (type !== 'expired'),                        // real choice vs re-prompt trigger
                gpcEnabled: isGpcEnabled(),
                bannerVersion: BANNER_VERSION,
                configVersion: (globalConfig && globalConfig.configVersion) || '',    // WHAT-told (legal config version)
                configLastUpdated: (globalConfig && globalConfig.lastUpdated) || '',  // WHAT-told (legal text date)
                pageUrl: originAndPath(location)                              // scheme+host+path only (no query/hash): data minimisation
            };
            /* HD-0003-14: optional provenance marker merged into the LOG payload
               ONLY (e.g. { source:'handoff', handoffOrigin }). Never written to
               the beexy_consent cookie, so cfg.version is untouched (Rule 10). */
            if (extra && typeof extra === 'object') {
                for (var ek in extra) {
                    if (Object.prototype.hasOwnProperty.call(extra, ek)) { payloadObj[ek] = extra[ek]; }
                }
            }
            var payload = JSON.stringify(payloadObj);
            if (navigator.sendBeacon) {
                navigator.sendBeacon(cfg.logEndpoint, payload);
            } else {
                var xhr = new XMLHttpRequest();
                xhr.open('POST', cfg.logEndpoint, true);
                xhr.setRequestHeader('Content-Type', 'application/json');
                xhr.send(payload);
            }
        } catch (e) { /* silent */ }
    }

    /* ═══════════════════════════════════════════════
       BANNER ACTIONS
       ═══════════════════════════════════════════════ */

    /* ---------------------------------------------
       RELOAD ON CONSENT (v1.6.0, Pro+)
       --------------------------------------------- */

    var RELOAD_AFTER_CONSENT_DELAY = 400;   // ms; exceeds the 200ms sendConsentEvents delay so dataLayer events fire + sendBeacon flushes before nav
    var RELOAD_GUARD_KEY = 'beexyConsentReloadScheduled';
    var RELOAD_GUARD_WINDOW_MS = 10000;     // short-lived guard; generously exceeds a reload+init cycle. Real loop-safety is structural (returning-visitor branch never calls handleConsent); this is defense in depth.

    // Pure (logic-identical to test/unit/shouldScheduleReload.fixture.js)
    function isReloadGuardActive(storedRaw, nowMs, windowMs) {
        if (!storedRaw) return false;
        var ts = parseInt(storedRaw, 10);
        if (isNaN(ts)) return false;
        return (nowMs - ts) < windowMs;
    }

    function shouldScheduleReload(reloadFlag, storedGuardRaw, nowMs, windowMs) {
        if (reloadFlag !== true) return false;
        return !isReloadGuardActive(storedGuardRaw, nowMs, windowMs);
    }

    // Impure sessionStorage I/O (house try/catch style, per the expired-event guard)
    function readReloadGuard() {
        try { return window.sessionStorage.getItem(RELOAD_GUARD_KEY); }
        catch (e) { return null; }
    }

    function markReloadScheduled(nowMs) {
        try { window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(nowMs)); }
        catch (e) {}
    }

    /* The phone-use mark (1.14.0, design 2026-11-12).
       Built per: docs/superpowers/plans/2026-11-12-region-cookie-phone-switch-build.md
       Only the visitor's choice in the banner (handleConsent) passes the site's
       switch here; no other writer of beexy_consent adds the field.
       Logic-identical to test/unit/phoneUseMark.fixture.js (mirror changes in
       the same commit). */
    function withPhoneUseMark(record, phoneUseOn) {
        if (phoneUseOn === true) { record.regionCookiePhoneUse = true; }
        return record;
    }

    function handleConsent(type) {
        var permissions = { necessary: true };
        var toggles = document.querySelectorAll('.beexy-consent-toggle');
        for (var i = 0; i < toggles.length; i++) {
            var cat = toggles[i].getAttribute('data-category');
            if (type === 'accept-all') {
                permissions[cat] = true;
            } else if (type === 'deny-all' && cat !== 'necessary') {
                permissions[cat] = false;
            } else {
                permissions[cat] = toggles[i].classList.contains('beexy-consent-active');
            }
        }
        permissions.necessary = true;
        if (type === 'dnsmpi') {
            permissions.analytics = false;
            permissions.marketing = false;
        }

        consentState.permissions = permissions;
        consentState.explicitConsent = true;

        var consentExpiry = getConsentExpiry();
        writeConsentRecord(withPhoneUseMark({
            cid: getOrCreateConsentId(),
            version: consentState.version,
            permissions: permissions,
            explicitConsent: true,
            timestamp: new Date().toISOString(),
            region: cfg.region,
            gpcApplied: isGpcEnabled()
        }, cfg.regionCookiePhoneUse), consentExpiry);
        // Never store a failed lookup ("unknown") as the region (backlog 70).
        if (isKnownRegion(cfg.region)) {
            setCookie(GEO_COOKIE_NAME, cfg.region, consentExpiry);
        }
        syncReloadRef(permissions);

        closeBanner();
        showWidget();
        sendConsentEvents(type, permissions);
        logConsent(type, permissions);

        window.beexyConsent = consentState;

        // v1.6.0: reload once so every tag measures this page under the chosen
        // consent (query + hash preserved). Deferred past the 200ms dataLayer
        // events + sendBeacon flush. Loop-safe: the reloaded page takes the
        // returning-visitor branch, which never calls handleConsent. The
        // readCookie precondition skips the reload when the consent cookie did
        // not persist (fully storage-denied context), so it cannot loop where
        // consent can never stick.
        if (cfg.reloadOnConsent && readCookie(cfg.cookieName)) {
            var reloadNow = new Date().getTime();
            if (shouldScheduleReload(cfg.reloadOnConsent, readReloadGuard(), reloadNow, RELOAD_GUARD_WINDOW_MS)) {
                markReloadScheduled(reloadNow);
                // Reload flag: marks the reload's page so Identity's page counter and the
                // warehouse count it once; Transport forwards it as bx_reload and deletes it.
                // Since 1.15.0: written only when statistics or marketing is on after the choice
                // (after a full refusal Identity counts nothing, and Transport in its default mode
                // sends only essential data without a visitor id, which the warehouse's
                // same-visitor rule could not pair anyway), lives 5 minutes, root-domain scope.
                // A flag found at start-up is removed on pagehide; cancel that first, so it
                // cannot delete the flag written here for the next page. The reload itself
                // still follows every choice.
                if (shouldWriteReloadFlag(permissions)) {
                    window.removeEventListener('pagehide', onPageHideReloadFlag);
                    setCookie(RELOAD_FLAG_COOKIE, '1', RELOAD_FLAG_DAYS);
                }
                setTimeout(function () {
                    try { window.location.reload(); } catch (e) {}
                }, RELOAD_AFTER_CONSENT_DELAY);
            }
        }
    }

    /* ═══════════════════════════════════════════════
       BANNER SHOW / HIDE
       No cookie wall: page remains scrollable
       ═══════════════════════════════════════════════ */

    /* Fallback for browsers without dvh support: use window.innerHeight */
    function fixBannerHeight() {
        var banner = document.getElementById(cfg.bannerId);
        if (!banner || banner.style.display === 'none') return;
        var gap = window.innerWidth <= 600 ? 16 : 32;
        banner.style.maxHeight = (window.innerHeight - gap) + 'px';
    }

    var dvhSupported = (function () {
        try {
            var el = document.createElement('div');
            el.style.maxHeight = '100dvh';
            return el.style.maxHeight === '100dvh';
        } catch (e) { return false; }
    })();

    if (!dvhSupported) {
        window.addEventListener('resize', fixBannerHeight);
        window.addEventListener('orientationchange', function () {
            setTimeout(fixBannerHeight, 150);
        });
    }

    /* inert only where the banner set it (1.13.1).
       Built per: docs/superpowers/plans/2026-11-12-blur-own-layer-build.md
       Logic-identical to test/unit/backgroundInert.fixture.js (mirror changes
       in the same commit). */
    var bannerInertNodes = [];

    function markBackgroundInert(children, skipId) {
        var marked = [];
        for (var i = 0; i < children.length; i++) {
            var el = children[i];
            if (el.id === skipId || el.hasAttribute('inert')) continue;
            el.setAttribute('inert', '');
            marked.push(el);
        }
        return marked;
    }

    function clearBackgroundInert(marked) {
        for (var i = 0; i < marked.length; i++) {
            marked[i].removeAttribute('inert');
        }
        return [];
    }

    function showBanner() {
        var banner = document.getElementById(cfg.bannerId);
        var overlay = document.getElementById(cfg.overlayId);
        if (banner && overlay) {
            /* WCAG 2.4.3: save current focus so we can restore it on close */
            lastFocusedElement = document.activeElement;

            banner.style.display = '';
            if (!dvhSupported) fixBannerHeight();
            if (cfg.showOverlay) {
                overlay.style.display = 'block';
            }
            hideWidget();

            /* WCAG 1.3.1: mark background inert so screen readers stay inside the dialog.
               Only elements not inert yet are marked and remembered (1.13.1). */
            bannerInertNodes = bannerInertNodes.concat(markBackgroundInert(document.body.children, cfg.containerId));

            /* WCAG 2.4.3 + BACKLOG #20: initial focus lands on the banner
               shell itself (not the Consent tab). The shell carries
               tabindex="-1" and the .beexy-consent-shell-focused class paints an
               outer ring around the whole dialog. The ring persists through
               mouse interaction with inner controls. The keydown listener
               below removes the class on the user's first navigation key
               and transfers focus to the Consent tab so the inner
               :focus-visible ring takes over for keyboard users. */
            setTimeout(function () {
                banner.classList.add('beexy-consent-shell-focused');
                banner.focus({ preventScroll: true });
            }, 50);

            /* WCAG 4.1.3: announce banner title to screen readers */
            var liveRegion = document.getElementById('beexyConsentLiveRegion');
            if (liveRegion) {
                var bannerTitle = document.getElementById('beexyConsentTitle');
                liveRegion.textContent = bannerTitle ? bannerTitle.textContent : '';
            }

            /* Sync toggle states to stored consent (if any) */
            if (consentState.permissions) {
                var toggles = document.querySelectorAll('.beexy-consent-toggle');
                for (var i = 0; i < toggles.length; i++) {
                    if (toggles[i].classList.contains('beexy-consent-disabled')) continue;
                    var cat = toggles[i].getAttribute('data-category');
                    if (consentState.permissions[cat]) {
                        toggles[i].classList.add('beexy-consent-active');
                        toggles[i].setAttribute('aria-checked', 'true');
                    } else {
                        toggles[i].classList.remove('beexy-consent-active');
                        toggles[i].setAttribute('aria-checked', 'false');
                    }
                }
                updateDetailsBtns();
            }
        }
    }

    function closeBanner() {
        var banner = document.getElementById(cfg.bannerId);
        var overlay = document.getElementById(cfg.overlayId);
        if (banner && overlay) {
            banner.style.display = 'none';
            if (cfg.showOverlay) {
                overlay.style.display = 'none';
            }

            /* WCAG 1.3.1: remove inert only where the banner set it (1.13.1) */
            bannerInertNodes = clearBackgroundInert(bannerInertNodes);

            /* WCAG 4.1.3: clear live region */
            var liveRegion = document.getElementById('beexyConsentLiveRegion');
            if (liveRegion) liveRegion.textContent = '';

            /* BACKLOG #20: clean up shell-focused class on close so the next
               banner open starts with a fresh shell-focused state. */
            var bannerOnClose = document.getElementById(cfg.bannerId);
            if (bannerOnClose) bannerOnClose.classList.remove('beexy-consent-shell-focused');

            /* WCAG 2.4.3: restore focus to element that was active before banner opened */
            if (lastFocusedElement && lastFocusedElement.focus) {
                lastFocusedElement.focus();
            } else {
                var widget = document.getElementById(cfg.widgetId);
                if (widget) widget.focus({ focusVisible: true });
            }
            lastFocusedElement = null;
        }
    }

    /* ═══════════════════════════════════════════════
       RE-OPEN CONSENT WIDGET
       Floating button shown after banner is dismissed
       ═══════════════════════════════════════════════ */

    function showWidget() {
        var widget = document.getElementById(cfg.widgetId);
        if (widget) widget.style.display = 'flex';
    }

    function hideWidget() {
        var widget = document.getElementById(cfg.widgetId);
        if (widget) widget.style.display = 'none';
    }

    /* ═══════════════════════════════════════════════
       TAB SWITCHING
       ═══════════════════════════════════════════════ */

    function switchTab(tab) {
        var panels = document.querySelectorAll('.beexy-consent-panel');
        var tabs = document.querySelectorAll('.beexy-consent-tab');
        for (var i = 0; i < panels.length; i++) panels[i].classList.remove('beexy-consent-active');
        for (var j = 0; j < tabs.length; j++) tabs[j].classList.remove('beexy-consent-active');

        var panel = document.getElementById(tab + 'Panel');
        if (panel) panel.classList.add('beexy-consent-active');

        for (var k = 0; k < tabs.length; k++) {
            if (tabs[k].getAttribute('data-tab') === tab) {
                tabs[k].classList.add('beexy-consent-active');
                break;
            }
        }

        /* WS4: lazy-load translated purposes on first Details open. */
        if (tab === 'details' && resolvedLang !== 'en' && !purposesRequested) {
            purposesRequested = true;
            loadCookiePurposes(cookieDatabaseTier, resolvedLang, patchPurposeCells);
        }
    }

    /* WS4: after translations arrive, patch only the purpose text cells in place.
       textContent (not innerHTML) is XSS-safe; touches no listeners or structure. */
    function patchPurposeCells() {
        if (!purposeTranslations) return;
        var cells = document.querySelectorAll('#detailsPanel td[data-pid]');
        for (var i = 0; i < cells.length; i++) {
            var pid = cells[i].getAttribute('data-pid');
            if (pid && purposeTranslations[pid]) {
                cells[i].textContent = purposeTranslations[pid];
            }
        }
    }

    /* ═══════════════════════════════════════════════
       CATEGORY EXPAND / COLLAPSE
       ═══════════════════════════════════════════════ */

    function toggleCategory(header) {
        var category = header.closest('.beexy-consent-category');
        var all = document.querySelectorAll('.beexy-consent-category');
        for (var i = 0; i < all.length; i++) {
            if (all[i] !== category) all[i].classList.remove('expanded');
        }
        category.classList.toggle('expanded');
    }

    /* ═══════════════════════════════════════════════
       TOGGLE SWITCHES
       ═══════════════════════════════════════════════ */

    function toggleSwitch(toggle, event) {
        if (event) event.stopPropagation();
        if (toggle.classList.contains('beexy-consent-disabled')) return;
        toggle.classList.toggle('beexy-consent-active');
        toggle.setAttribute('aria-checked', toggle.classList.contains('beexy-consent-active') ? 'true' : 'false');
        updateDetailsBtns();
    }

    function updateDetailsBtns() {
        var toggles = document.querySelectorAll('.beexy-consent-toggle:not(.beexy-consent-disabled)');
        var allActive = true;
        var noneActive = true;
        for (var i = 0; i < toggles.length; i++) {
            if (!toggles[i].classList.contains('beexy-consent-active')) { allActive = false; }
            if (toggles[i].classList.contains('beexy-consent-active')) { noneActive = false; }
        }
        if (getModelName() === 'opt-in') {
            /* 3-button layout: enable "Allow selection" when any non-necessary toggle is on */
            var selBtn = document.getElementById('beexyConsentAllowSelBtn');
            if (selBtn) selBtn.disabled = noneActive;
        } else {
            /* opt-out / opt-out-gpc: dynamic left button */
            var denySelBtn = document.getElementById('beexyConsentDenySelBtn');
            if (!denySelBtn) return;
            denySelBtn.textContent = noneActive ? getText('buttons.denyAll') : getText('buttons.allowSelection');
            denySelBtn._consentType = noneActive ? 'deny-all' : 'selected';
        }
    }

    /* ═══════════════════════════════════════════════
       MULTI-DOMAIN CONSENT HANDOFF (HD-0003-14, A1)
       Built per: docs/superpowers/plans/2026-10-08-handoff-consent-a1.md

       A single controller runs several of its own registrable domains as one
       tracking setup. On a cross-domain link click we carry the consent
       decision in a short-lived, keyless, in-band URL token (param bx_hs) so
       the destination applies it silently instead of re-prompting. Integrity =
       freshness window + same-browser fingerprint + perimeter-subset +
       same-controller allowlist, and the destination re-logs its OWN fresh
       proof (the token is a skip-the-prompt hint, never the Art. 7 proof).
       cfg.version is untouched (Rule 10); the beexy_consent schema does not
       change. Pure helpers below are logic-identical companions to
       test/unit/handoff{Fingerprint,Token,Validate,Perimeter}.fixture.js;
       mirror any change in the same commit.
       ═══════════════════════════════════════════════ */

    var HANDOFF_PARAM = 'bx_hs';
    // 1.15.2: the token's second copy after '#' (bxhs_<token>). Letters, digits, '-'
    // and '_' only, so site scripts that treat the part after '#' as an element id do
    // not throw. Built per: docs/superpowers/plans/2026-11-19-handoff-carriers-1.16.0-build.md
    var HANDOFF_HASH_PREFIX = 'bxhs_';
    var HANDOFF_TOKEN_VERSION = 1;
    var HANDOFF_FRESHNESS_MS = 120000; // 2 minutes, matches Google's _gl linker TTL

    /* Fast non-crypto FNV-1a over userAgent + timezone offset + language,
       joined by '|' so field boundaries cannot collide. Same formulation as
       pidOf. Binds a token to the minting browser; NOT cryptographic proof. */
    function computeHandoffFingerprint(userAgent, tzOffset, language) {
        var str = String(userAgent == null ? '' : userAgent) + '|' +
                  String(tzOffset == null ? '' : tzOffset) + '|' +
                  String(language == null ? '' : language);
        var h = 0x811c9dc5;
        for (var i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
        }
        return ('0000000' + h.toString(16)).slice(-8);
    }

    /* base64url (hub DR-24): no %, no ://, no domain pattern, so a WAF never
       trips on the URL param. UTF-8 safe though the payload is ASCII. */
    function base64urlEncode(str) {
        var b64 = btoa(unescape(encodeURIComponent(String(str))));
        return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }

    function base64urlDecode(s) {
        var t = String(s).replace(/-/g, '+').replace(/_/g, '/');
        while (t.length % 4) { t += '='; }
        return decodeURIComponent(escape(atob(t)));
    }

    /* Canonical token payload. `u` (the _bx_uid identity co-payload) is included
       only when a uid is present; its absence is normal and lossless for the
       consent backbone (design D4). */
    function buildHandoffPayload(opts) {
        opts = opts || {};
        var perms = opts.permissions || {};
        var payload = {
            v: HANDOFF_TOKEN_VERSION,
            t: opts.mintedAt,
            f: opts.fingerprint,
            o: opts.origin,
            c: {
                p: {
                    necessary: !!perms.necessary,
                    preferences: !!perms.preferences,
                    analytics: !!perms.analytics,
                    marketing: !!perms.marketing
                },
                e: !!opts.explicit,
                g: !!opts.gpcApplied,
                r: opts.region == null ? '' : opts.region,
                cv: opts.schemaVersion
            }
        };
        if (opts.uid) { payload.u = opts.uid; }
        return payload;
    }

    function encodeHandoffToken(payload) {
        return base64urlEncode(JSON.stringify(payload));
    }

    /* Decode a bx_hs value to its object, or null on ANY malformation. Never
       throws: a bad token must fall through to the normal prompt, not break init. */
    function decodeHandoffToken(token) {
        if (token == null) { return null; }
        try {
            var obj = JSON.parse(base64urlDecode(token));
            return (obj && typeof obj === 'object') ? obj : null;
        } catch (e) {
            return null;
        }
    }

    var HANDOFF_CATEGORY_KEYS = ['necessary', 'preferences', 'analytics', 'marketing'];

    /* The destination accept/reject rule (keyless integrity, design section 6).
       Every environment value is passed in, so this stays pure. Any false
       result means: fall through to the normal prompt. */
    function isHandoffAcceptable(token, ctx) {
        ctx = ctx || {};
        if (!token || typeof token !== 'object') { return { ok: false, reason: 'bad-token' }; }
        if (token.v !== ctx.expectedVersion) { return { ok: false, reason: 'bad-version' }; }
        if (typeof token.t !== 'number' || !isFinite(token.t)) { return { ok: false, reason: 'bad-timestamp' }; }
        var age = ctx.nowMs - token.t;
        if (age < 0) { return { ok: false, reason: 'future' }; }
        if (age > ctx.freshnessMs) { return { ok: false, reason: 'stale' }; }
        if (!token.f || token.f !== ctx.recomputedFingerprint) { return { ok: false, reason: 'fingerprint-mismatch' }; }
        var c = token.c;
        if (!c || typeof c !== 'object') { return { ok: false, reason: 'bad-consent' }; }
        if (c.e !== true) { return { ok: false, reason: 'not-explicit' }; } // defense-in-depth: only carry an EXPLICIT decision
        if (c.cv !== ctx.cfgVersion) { return { ok: false, reason: 'schema-mismatch' }; }
        if (ctx.destInPerimeter !== true) { return { ok: false, reason: 'dest-not-in-perimeter' }; }
        if (ctx.originInPerimeter !== true) { return { ok: false, reason: 'origin-not-in-perimeter' }; }
        var p = c.p || {};
        var known = ctx.knownCategories || [];
        for (var i = 0; i < HANDOFF_CATEGORY_KEYS.length; i++) {
            var k = HANDOFF_CATEGORY_KEYS[i];
            if (p[k] === true && known.indexOf(k) === -1) { return { ok: false, reason: 'purpose-superset' }; }
        }
        return { ok: true, reason: 'ok' };
    }

    /* Perimeter (same-controller) matching by registrable domain. computeRootDomain
       is passed in (matches the fixture's dependency injection) so these bodies
       stay byte-identical to test/unit/handoffPerimeter.fixture.js; call sites
       pass the in-scope computeRootDomain. */
    function toRegistrableKey(host, computeRootDomain) {
        var r = computeRootDomain(host, '');
        if (!r) { return ''; }
        return r.charAt(0) === '.' ? r.slice(1) : r;
    }

    function perimeterRegistrableDomains(siblingDomains, computeRootDomain) {
        var out = [];
        var seen = {};
        if (!Array.isArray(siblingDomains)) { return out; }
        for (var i = 0; i < siblingDomains.length; i++) {
            var row = siblingDomains[i];
            if (!row || typeof row.domain !== 'string') { continue; }
            var key = toRegistrableKey(row.domain.trim(), computeRootDomain);
            if (!key || seen[key]) { continue; }
            seen[key] = true;
            out.push(key);
        }
        return out;
    }

    function isHostInPerimeter(host, siblingDomains, computeRootDomain) {
        var key = toRegistrableKey(host, computeRootDomain);
        if (!key) { return false; }
        return perimeterRegistrableDomains(siblingDomains, computeRootDomain).indexOf(key) !== -1;
    }

    function isDecorableSibling(targetHost, currentHost, siblingDomains, computeRootDomain) {
        var targetKey = toRegistrableKey(targetHost, computeRootDomain);
        var currentKey = toRegistrableKey(currentHost, computeRootDomain);
        if (!targetKey || !currentKey) { return false; }
        if (targetKey === currentKey) { return false; }
        var perim = perimeterRegistrableDomains(siblingDomains, computeRootDomain);
        return perim.indexOf(targetKey) !== -1 && perim.indexOf(currentKey) !== -1;
    }

    /* ─────────────────────────────────────────────
       HANDOFF, DESTINATION APPLY (HD-0003-14)
       getHandoffParam / stripHandoffParam / getHandoffHash / stripHandoffHash /
       splitUrlParts / collectHandoffCandidates / hasHandoffCopy /
       withoutHandoffCopies / destinationWouldPromptFor are
       logic-identical companions to test/unit/handoffApply.fixture.js (mirror
       in the same commit); test/unit/handoffCarriers.test.js checks the text.
       The three functions below them are the browser glue
       (window.location / history / cookie / events), verified in the test rig.
       ───────────────────────────────────────────── */

    function getHandoffParam(search, paramName) {
        var q = String(search == null ? '' : search);
        if (q.charAt(0) === '?') { q = q.slice(1); }
        if (!q) { return null; }
        var pairs = q.split('&');
        for (var i = 0; i < pairs.length; i++) {
            if (!pairs[i]) { continue; }
            var eq = pairs[i].indexOf('=');
            var key = eq === -1 ? pairs[i] : pairs[i].slice(0, eq);
            if (key === paramName) {
                var val = eq === -1 ? '' : pairs[i].slice(eq + 1);
                try { return decodeURIComponent(val); } catch (e) { return val; }
            }
        }
        return null;
    }

    function stripHandoffParam(url, paramName) {
        var u = String(url == null ? '' : url);
        var hash = '';
        var hashIdx = u.indexOf('#');
        if (hashIdx !== -1) { hash = u.slice(hashIdx); u = u.slice(0, hashIdx); }
        var qIdx = u.indexOf('?');
        if (qIdx === -1) { return u + hash; }
        var base = u.slice(0, qIdx);
        var pairs = u.slice(qIdx + 1).split('&');
        var kept = [];
        for (var i = 0; i < pairs.length; i++) {
            if (!pairs[i]) { continue; }
            var eq = pairs[i].indexOf('=');
            var key = eq === -1 ? pairs[i] : pairs[i].slice(0, eq);
            if (key === paramName) { continue; }
            kept.push(pairs[i]);
        }
        return base + (kept.length ? '?' + kept.join('&') : '') + hash;
    }

    /* 1.15.2: the token's copy after '#' (bxhs_<token>), or null. Takes the hash with
       or without its leading '#'. Reads only the token's own characters (base64url:
       letters, digits, '-', '_'), so text another script adds after it does not count. */
    function getHandoffHash(hash, prefix) {
        var h = String(hash == null ? '' : hash);
        if (h.charAt(0) === '#') { h = h.slice(1); }
        if (!prefix || h.indexOf(prefix) !== 0) { return null; }
        var m = h.slice(prefix.length).match(/^[A-Za-z0-9_-]+/);
        return m ? m[0] : null;
    }

    /* 1.15.2: the URL without its '#bxhs_<token>' copy. Any other text after '#' stays
       (one '&' right after the token goes with it). */
    function stripHandoffHash(url, prefix) {
        var u = String(url == null ? '' : url);
        var hashIdx = u.indexOf('#');
        if (!prefix || hashIdx === -1) { return u; }
        var frag = u.slice(hashIdx + 1);
        if (frag.indexOf(prefix) !== 0) { return u; }
        var rest = frag.slice(prefix.length);
        var m = rest.match(/^[A-Za-z0-9_-]*/);
        rest = rest.slice(m[0].length);
        if (rest.charAt(0) === '&') { rest = rest.slice(1); }
        return u.slice(0, hashIdx) + (rest ? '#' + rest : '');
    }

    /* 1.15.2: the '?' part and the '#' part of a URL string ('' when absent). */
    function splitUrlParts(url) {
        var u = String(url == null ? '' : url);
        var hash = '';
        var hashIdx = u.indexOf('#');
        if (hashIdx !== -1) { hash = u.slice(hashIdx); u = u.slice(0, hashIdx); }
        var qIdx = u.indexOf('?');
        return { search: qIdx === -1 ? '' : u.slice(qIdx), hash: hash };
    }

    /* 1.15.2: every place the browser keeps the arrival address, in this order: the
       '?' part, the '#' part, the browser's record of the loaded address (a script may
       have rewritten the address since), and the previous page's '?' part when that
       page is on this origin (a script redirect or meta refresh). Returns each distinct
       raw token once, with where it was found. */
    function collectHandoffCandidates(src, paramName, prefix) {
        src = src || {};
        var out = [];
        var seen = {};
        function add(value, from) {
            if (!value || Object.prototype.hasOwnProperty.call(seen, value)) { return; }
            seen[value] = true;
            out.push({ value: value, from: from });
        }
        add(getHandoffParam(src.search, paramName), 'query');
        add(getHandoffHash(src.hash, prefix), 'hash');
        if (src.navUrl) {
            var nav = splitUrlParts(src.navUrl);
            add(getHandoffParam(nav.search, paramName), 'page-record');
            add(getHandoffHash(nav.hash, prefix), 'page-record');
        }
        if (src.referrer && src.origin && String(src.referrer).indexOf(src.origin + '/') === 0) {
            add(getHandoffParam(splitUrlParts(src.referrer).search, paramName), 'previous-page');
        }
        return out;
    }

    /* 1.15.2: does the URL carry a copy of the token, after '?' or after '#'? */
    function hasHandoffCopy(url, paramName, prefix) {
        var parts = splitUrlParts(url);
        if (getHandoffParam(parts.search, paramName) !== null) { return true; }
        return !!prefix && parts.hash.indexOf('#' + prefix) === 0;
    }

    /* 1.15.2: the URL without any copy of the token. A URL without a copy comes back
       exactly as it is, so an address the banner did not decorate is never rewritten. */
    function withoutHandoffCopies(url, paramName, prefix) {
        if (url == null) { return null; }
        if (!hasHandoffCopy(url, paramName, prefix)) { return url; }
        return stripHandoffHash(stripHandoffParam(url, paramName), prefix);
    }

    function destinationWouldPromptFor(parsed, cfgVersion, expired) {
        if (!parsed) { return true; }
        if (parsed.version !== cfgVersion) { return true; }
        if (expired) { return true; }
        if (parsed.explicitConsent === true) { return false; }
        return true;
    }

    /* Read the token from every place the browser keeps the arrival address
       (collectHandoffCandidates, 1.15.2), ALWAYS strip both copies from the current
       address (valid or not, design section 8), and return the decoded tokens in
       order, each with where it was found. Empty when there is none. */
    function consumeHandoffFromUrl() {
        var navUrl = '';
        try {
            var navEntries = (window.performance && typeof window.performance.getEntriesByType === 'function')
                ? window.performance.getEntriesByType('navigation') : [];
            if (navEntries && navEntries.length && typeof navEntries[0].name === 'string') { navUrl = navEntries[0].name; }
        } catch (e) { navUrl = ''; }
        var found = collectHandoffCandidates({
            search: location.search,
            hash: location.hash,
            navUrl: navUrl,
            referrer: document.referrer,
            origin: location.protocol + '//' + location.host
        }, HANDOFF_PARAM, HANDOFF_HASH_PREFIX);
        // Only an address that carries a copy is rewritten, and the page's own history
        // data is kept (review fix, 1.15.2).
        var here = location.href;
        var cleaned = withoutHandoffCopies(here, HANDOFF_PARAM, HANDOFF_HASH_PREFIX);
        if (cleaned !== here) {
            try {
                if (window.history && typeof window.history.replaceState === 'function') {
                    window.history.replaceState(window.history.state, '', cleaned);
                }
            } catch (e) { /* replaceState unavailable: tokens still consumed, no leak of behavior */ }
        }
        var tokens = [];
        for (var i = 0; i < found.length; i++) {
            var token = decodeHandoffToken(found[i].value);
            if (token) { tokens.push({ token: token, from: found[i].from }); }
        }
        return tokens;
    }

    /* D-A1-4: does this domain currently have a valid, explicit, non-expired
       local choice (which must win over any inbound token)? If so, do NOT apply
       the handoff. Mirrors the branch predicates below. */
    function destinationWouldPrompt() {
        var existing = readCookie(cfg.cookieName);
        var parsed = null;
        if (existing) { try { parsed = JSON.parse(existing); } catch (e) { parsed = null; } }
        var expired = parsed ? isConsentExpired(parsed, getConsentExpiry(), 1) : false;
        return destinationWouldPromptFor(parsed, cfg.version, expired);
    }

    /* Validate an inbound token and, if acceptable, write this domain's OWN
       fresh beexy_consent from the carried decision, apply Consent Mode, take
       the silent path (no prompt), and re-log a fresh proof marked
       source:'handoff'. Returns true when applied, false otherwise (caller then
       falls through to the normal prompt). No reload: consent is set at init
       before tags fire, so the reload path (handleConsent only) is not needed.
       CONTRACT: the single caller gates this behind destinationWouldPrompt()
       (D-A1-4, a local explicit choice wins); this function does not itself
       re-check for an existing local choice. */
    function applyHandoffConsent(token) {
        var sibs = window.beexyConsentSiblingDomains;
        var categories = (globalConfig && globalConfig.categories) || [];
        var knownCategories = [];
        for (var i = 0; i < categories.length; i++) {
            if (categories[i] && categories[i].key) { knownCategories.push(categories[i].key); }
        }
        var ctx = {
            nowMs: Date.now(),
            freshnessMs: HANDOFF_FRESHNESS_MS,
            expectedVersion: HANDOFF_TOKEN_VERSION,
            recomputedFingerprint: computeHandoffFingerprint(navigator.userAgent, new Date().getTimezoneOffset(), navigator.language),
            cfgVersion: cfg.version,
            destInPerimeter: isHostInPerimeter(location.hostname, sibs, computeRootDomain),
            originInPerimeter: isHostInPerimeter(token && token.o, sibs, computeRootDomain),
            knownCategories: knownCategories
        };
        var verdict = isHandoffAcceptable(token, ctx);
        if (!verdict.ok) {
            if (window.beexyConsentEnableDebugLogging) {
                console.log('[Beexy Consent] handoff token rejected (' + verdict.reason + '), normal prompt');
            }
            return false;
        }
        var carried = token.c.p;
        var permissions = {
            necessary: true,
            preferences: !!carried.preferences,
            analytics: !!carried.analytics,
            marketing: !!carried.marketing
        };
        // The cookie + geo below intentionally record the ORIGIN's region (the
        // region the decision was made under), falling back to this domain's
        // region only when the token omitted it. Mirrors handleConsent /
        // writeProvisionalConsent writing beexy_geo at the consent expiry.
        var carriedRegion = (token.c.r == null || token.c.r === '') ? cfg.region : token.c.r;
        consentState.permissions = permissions;
        consentState.explicitConsent = true;
        var expiry = getConsentExpiry();
        writeConsentRecord({
            cid: getOrCreateConsentId(),
            version: consentState.version,
            permissions: permissions,
            explicitConsent: true,
            timestamp: new Date().toISOString(),
            region: carriedRegion,
            gpcApplied: !!token.c.g
        }, expiry);
        // The carried region may be "unknown"; it stays in the consent record
        // above but is never stored as this site's region cookie (backlog 70).
        if (isKnownRegion(carriedRegion)) {
            setCookie(GEO_COOKIE_NAME, carriedRegion, expiry);
        }
        window.beexyConsent = consentState;
        if (window.beexyConsentEnableDebugLogging) {
            console.log('[Beexy Consent] handoff applied from ' + token.o + ' (silent, no prompt)');
        }
        sendConsentEvents('existing', permissions);
        logConsent('existing', permissions, { source: 'handoff', handoffOrigin: token.o });
        showWidget();
        return true;
    }

    /* ─────────────────────────────────────────────
       HANDOFF, ORIGIN MINT + DECORATE (HD-0003-14)
       decorateLinkHref is a logic-identical companion to
       test/unit/handoffDecorate.fixture.js (mirror in the same commit).
       installHandoffDecorator is the browser glue (delegated listener + mint),
       verified in the test rig. Anchors are the primary case; programmatic /
       SPA navigations and form posts are a documented limitation (design
       section 5), to revisit in a later increment.
       ───────────────────────────────────────────── */

    function decorateLinkHref(href, tokenValue, paramName, hashPrefix) {
        var stripped = stripHandoffHash(stripHandoffParam(href, paramName), hashPrefix);
        var hash = '';
        var hashIdx = stripped.indexOf('#');
        var base = stripped;
        if (hashIdx !== -1) { hash = stripped.slice(hashIdx); base = stripped.slice(0, hashIdx); }
        var sep = base.indexOf('?') === -1 ? '?' : '&';
        // 1.15.2: a second copy after '#' survives a redirect that drops the '?' part.
        // Only when the link has no '#' of its own, so an anchor or route keeps working.
        if (!hash && hashPrefix) { hash = '#' + hashPrefix + tokenValue; }
        return base + sep + paramName + '=' + tokenValue + hash;
    }

    function installHandoffDecorator() {
        if (!cfg.crossDomainHandoff) { return; }
        var sibs = window.beexyConsentSiblingDomains;
        if (!Array.isArray(sibs) || !sibs.length) { return; } // no perimeter => nothing to decorate

        function decorateOnActivate(e) {
            try {
                // Walk up to the nearest anchor that carries an href.
                var el = e.target;
                var anchor = null;
                while (el && el.nodeType === 1) {
                    if (el.tagName && el.tagName.toLowerCase() === 'a' && el.getAttribute('href')) { anchor = el; break; }
                    el = el.parentNode;
                }
                if (!anchor) { return; }
                // Only carry consent for a visitor who has made an explicit choice.
                if (!(consentState && consentState.explicitConsent === true)) { return; }
                // Only a genuine cross-domain hop to a covered sibling is decorated.
                if (!isDecorableSibling(anchor.hostname, location.hostname, sibs, computeRootDomain)) { return; }
                // Mint fresh at activation time so t and f reflect this moment.
                var tokenValue = encodeHandoffToken(buildHandoffPayload({
                    mintedAt: Date.now(),
                    fingerprint: computeHandoffFingerprint(navigator.userAgent, new Date().getTimezoneOffset(), navigator.language),
                    origin: toRegistrableKey(location.hostname, computeRootDomain),
                    permissions: consentState.permissions,
                    explicit: true,
                    gpcApplied: isGpcEnabled(),
                    region: cfg.region,
                    schemaVersion: cfg.version,
                    uid: readCookie('_bx_uid') // present only when the Webloader has set it; omitted otherwise
                }));
                // 1.15.2: the decorated address stays for the token's 2 valid minutes,
                // then the original comes back. A site script that cancels the click and
                // navigates later reads the address at that later moment (GTM's "Wait for
                // tags" on a link-click trigger, gevel.nl 2026-11-19), so putting the
                // original back in the next task lost the token. One pending put-back per
                // link. The kept original is used only while the link still holds what the
                // banner wrote; if a site script changed the link meanwhile, its change stays
                // and only the token copies are taken out (also for a copied link element).
                var pending = anchor.__beexyHandoffRestore;
                var current = anchor.getAttribute('href');
                if (pending) { clearTimeout(pending.timer); }
                var originalHref = (pending && current === pending.decorated) ? pending.href : withoutHandoffCopies(current, HANDOFF_PARAM, HANDOFF_HASH_PREFIX);
                anchor.href = decorateLinkHref(anchor.href, tokenValue, HANDOFF_PARAM, HANDOFF_HASH_PREFIX);
                var decorated = anchor.getAttribute('href');
                anchor.__beexyHandoffRestore = {
                    href: originalHref,
                    decorated: decorated,
                    timer: setTimeout(function () {
                        anchor.__beexyHandoffRestore = null;
                        var now = anchor.getAttribute('href');
                        var back = now === decorated ? originalHref : withoutHandoffCopies(now, HANDOFF_PARAM, HANDOFF_HASH_PREFIX);
                        if (back === null) { anchor.removeAttribute('href'); }
                        else if (back !== now) { anchor.setAttribute('href', back); }
                    }, HANDOFF_FRESHNESS_MS)
                };
                if (window.beexyConsentEnableDebugLogging) {
                    console.log('[Beexy Consent] handoff link decorated -> ' + anchor.hostname);
                }
            } catch (err) { /* never break a click */ }
        }

        // Capture phase so the href is rewritten before default navigation. click
        // covers left-click + keyboard (Enter on a focused anchor dispatches click);
        // auxclick covers middle-click.
        document.addEventListener('click', decorateOnActivate, true);
        document.addEventListener('auxclick', decorateOnActivate, true);
    }

    /* ═══════════════════════════════════════════════
       CHECK EXISTING CONSENT
       ═══════════════════════════════════════════════ */

    /* autoShowOrSuppress: internal helper. Called from
       checkExistingConsent() at every site where the banner would
       normally auto-show (no cookie, stale schema, parse error).
       If suppressOnPrivacyPage is enabled and the current page matches
       privacyUrl, show only the floating widget so the visitor can read
       the privacy policy without being blocked. Otherwise show the
       popup. Public API entry points (beexyConsentAPI.showBanner,
       resetConsent) bypass this and call showBanner() directly because
       the user explicitly requested the popup. */
    function autoShowOrSuppress() {
        if (cfg.suppressOnPrivacyPage && cfg.privacyPolicyUrl &&
            isOnPrivacyPage(window.location.href, cfg.privacyPolicyUrl)) {
            if (window.beexyConsentEnableDebugLogging) {
                console.log('[Beexy Consent] suppressed on privacy page (' + cfg.privacyPolicyUrl + ')');
            }
            showWidget();
            return;
        }
        showBanner();
    }

    function checkExistingConsent() {
        /* HD-0003-14 inbound consent handoff (pre-step). When the feature is on
           and a valid, fresh, same-browser, in-perimeter token is present AND
           this domain would otherwise prompt (D-A1-4: a real on-site choice
           always wins), apply the carried consent silently and skip the prompt.
           The token is stripped from the URL whether or not it is applied. When
           the feature is off this block is inert, so behaviour is identical to
           1.12.0. */
        if (cfg.crossDomainHandoff) {
            /* 1.15.2: the token may come from the '?' part, the '#' part, the
               browser's record of the loaded address or the previous page on this
               origin; each distinct token is tried in that order. */
            var inbound = consumeHandoffFromUrl();
            if (inbound.length && destinationWouldPrompt()) {
                for (var hi = 0; hi < inbound.length; hi++) {
                    if (window.beexyConsentEnableDebugLogging) {
                        console.log('[Beexy Consent] handoff token found in ' + inbound[hi].from);
                    }
                    try {
                        if (applyHandoffConsent(inbound[hi].token)) { return; }
                    } catch (e) {
                        // A token that passes the checks but cannot be applied (for example a
                        // crafted one without purposes) must never stop the banner from starting.
                        if (window.beexyConsentEnableDebugLogging) {
                            console.log('[Beexy Consent] handoff token unreadable, normal prompt');
                        }
                    }
                }
            }
        }
        var existing = readCookie(cfg.cookieName);
        if (!existing) {
            autoShowOrSuppress();
            return;
        }
        try {
            var parsed = JSON.parse(existing);
            /* COOKIE SCHEMA CHECK. cfg.version is the cookie schema
               version, not the release version. A mismatch means the
               cookie was written by a version of the banner that used
               a different schema. Today schema is at '1' and has been
               since launch. Do not bump cfg.version casually: every
               existing user re-consents on mismatch. See CLAUDE.md
               Rule 10 and src/banner/CONTEXT.md. */
            if (parsed.version !== cfg.version) {
                autoShowOrSuppress();
            } else if (isConsentExpired(parsed, getConsentExpiry(), 1)) {
                /* Consent has aged past the region's expiryDays
                   (minus 1-day grace for clock skew). Fire a
                   revocation event so GTM tags can differentiate
                   expiry-driven re-prompt from a first visit, then
                   re-prompt as if no cookie existed. The OLD cookie
                   is NOT deleted here: handleConsent() overwrites
                   it with a fresh timestamp on the user's next
                   choice. See BACKLOG #8, CLAUDE.md Rule 2.

                   SESSION-SCOPED FIRE-ONCE GUARD (BACKLOG #32). The
                   cookie stays expired until the user makes a choice,
                   so without a guard the 'expired' event would fire
                   on every page load of every un-chosen session. We
                   set a sessionStorage marker so GTM tags listening
                   on consent_outcome === 'expired' fire once per
                   browser session. Re-prompt still happens regardless.
                   try/catch covers incognito / disabled-storage
                   contexts (Safari Private, Firefox strict). */
                var expiredEventAlreadyFired = false;
                try {
                    expiredEventAlreadyFired = window.sessionStorage.getItem('beexyConsentExpiredEventFired') === '1';
                } catch (storageErr) {
                    /* sessionStorage unavailable, fall through to fire */
                }
                if (!expiredEventAlreadyFired) {
                    sendConsentEvents('expired', {
                        necessary: true,
                        preferences: false,
                        analytics: false,
                        marketing: false
                    });
                    /* Sheet-log the re-prompt only when opted in (cfg.logExpired,
                       default OFF). 'expired' is not a consent decision, so by
                       default it stays out of the Art. 7 proof log (data
                       minimisation); the dataLayer 'expired' event above still
                       fires, so GTM triggers are unaffected. */
                    if (cfg.logExpired) {
                        logConsent('expired', parsed.permissions);
                    }
                    try {
                        window.sessionStorage.setItem('beexyConsentExpiredEventFired', '1');
                    } catch (storageErr) {
                        /* sessionStorage write failed; event already fired so
                           next page load may re-fire but the impact is bounded
                           to the storage-unavailable case. */
                    }
                }
                autoShowOrSuppress();
            } else if (isExplicitConsent(parsed)) {
                consentState = parsed;
                window.beexyConsent = consentState;
                showWidget();
                sendConsentEvents('existing', parsed.permissions);
            } else {
                /* Non-explicit provisional cookie (Beexy Pixel fallback or the
                   banner's own region default, or a stale one). NOT a user
                   choice: do not replay it as consent. The grant block already
                   applied the region default; show the banner so the visitor can
                   choose / opt out. #44. */
                autoShowOrSuppress();
            }
        } catch (e) {
            autoShowOrSuppress();
        }
    }

    /* ═══════════════════════════════════════════════
       COOKIE DECLARATIONS
       Detect known services and build declaration tables.
       ═══════════════════════════════════════════════ */

    function detectKnownServices() {
        var knownServices = globalConfig.knownCookies || [];

        /* ─── LAYER 2 (RETAINED): script-presence detection ───
           For each service in the database, check if its script is loaded
           on the page (window global OR script-tag src). If so, surface
           ALL its cookies, even ones not yet set in document.cookie -
           for pre-consent transparency ("these are the cookies this site
           will set if you accept"). Only the 44 curated services, the Beexy
           service and OpenAI's Pixel (1.15.0) carry non-null scriptGlobal /
           scriptSrc, so this layer is mostly
           a no-op for OCD-only services in Medium / Large tiers.
           ─────────────────────────────────────────────────── */
        var predicted = [];
        var scripts = document.getElementsByTagName('script');
        for (var i = 0; i < knownServices.length; i++) {
            var svc = knownServices[i];
            var detected = false;

            if (svc.scriptGlobal && typeof window[svc.scriptGlobal] !== 'undefined') {
                detected = true;
            }
            if (!detected && svc.scriptSrc) {
                for (var j = 0; j < scripts.length; j++) {
                    var src = scripts[j].src || '';
                    if (src.indexOf(svc.scriptSrc) !== -1) {
                        detected = true;
                        break;
                    }
                }
            }

            if (detected) {
                for (var k = 0; k < svc.cookies.length; k++) {
                    predicted.push(svc.cookies[k]);
                }
            }
        }
        predictedCookies = predicted;

        /* ─── LAYER 0 (NEW): document.cookie → database lookup ───
           Scan cookies actually present on the page; for each, regex-match
           against every database entry's cookie name pattern (handling
           wildcard '*' the same way flattenKnownCookieNames does). On match,
           surface that database entry's metadata. This is the full-coverage
           path, works for any service in the loaded tier, no per-service
           detection signal required. Empty when no matching cookies are
           set yet (typical pre-consent state); populates as third-party
           scripts set their cookies after consent.
           ───────────────────────────────────────────────────────── */
        var actual = [];
        var actualCookies = parseActualCookies();
        if (actualCookies.length > 0) {
            for (var ai = 0; ai < knownServices.length; ai++) {
                var ksvc = knownServices[ai];
                var kcookies = ksvc.cookies || [];
                for (var ki = 0; ki < kcookies.length; ki++) {
                    var kc = kcookies[ki];
                    var rawName = kc.name || '';
                    if (!rawName) continue;
                    var escaped = rawName.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
                    var pattern = new RegExp('^' + escaped + '$');
                    for (var ac = 0; ac < actualCookies.length; ac++) {
                        if (pattern.test(actualCookies[ac].name)) {
                            actual.push(kc);
                            break; /* one match per database entry is enough */
                        }
                    }
                }
            }
        }
        actualMatchedCookies = actual;
    }

    function getCookiesForCategory(categoryKey) {
        /* Four-layer merge with de-dup by cookie name (BACKLOG #2 v1.4.0):
           - Layer 1: AUTO_NECESSARY_COOKIES (banner's own; 'necessary' only)
           - Layer 0: actualMatchedCookies (document.cookie → database, full coverage)
           - Layer 2: predictedCookies (script-presence, pre-consent transparency)
           - Layer 3: customCookies (Pro+ GTM template SIMPLE_TABLE field)
           Earlier layers win on collision (same metadata source anyway since
           Layers 0 + 2 read from the same knownCookies database). */
        var result = [];
        var seen = {};

        function add(c) {
            var key = (c.name || '').toLowerCase();
            if (!key || seen[key]) return;
            seen[key] = 1;
            result.push(c);
        }

        // Layer 1: AUTO_NECESSARY_COOKIES (only for 'necessary')
        if (categoryKey === 'necessary') {
            for (var i = 0; i < AUTO_NECESSARY_COOKIES.length; i++) {
                add(AUTO_NECESSARY_COOKIES[i]);
            }
        }

        // Layer 0: actual cookies on page matched to database (full-coverage path)
        for (var a = 0; a < actualMatchedCookies.length; a++) {
            if (actualMatchedCookies[a].category === categoryKey) {
                add(actualMatchedCookies[a]);
            }
        }

        // Layer 2: predicted cookies from detected scripts (pre-consent transparency)
        for (var j = 0; j < predictedCookies.length; j++) {
            if (predictedCookies[j].category === categoryKey) {
                add(predictedCookies[j]);
            }
        }

        // Layer 3: custom cookies from GTM template field
        for (var k = 0; k < customCookies.length; k++) {
            if ((customCookies[k].category || '').toLowerCase() === categoryKey) {
                add(customCookies[k]);
            }
        }

        return result;
    }

    /* Identity's kept-alive list from beexy-global.json (identityKeptAlive,
       1.15.0): its names and lifetime in days. Absent list (fallback or inline
       config without it): no name counts as kept alive. */
    function identityKeptAliveConfig() {
        var k = globalConfig && globalConfig.identityKeptAlive;
        return (k && Array.isArray(k.names)) ? k : null;
    }

    function isKeptAliveName(name) {
        var k = identityKeptAliveConfig();
        return !!k && k.names.indexOf(name) !== -1;
    }

    function identityKeepDays() {
        var k = identityKeptAliveConfig();
        return (k && typeof k.days === 'number' && k.days > 0) ? k.days : IDENTITY_KEEP_DAYS_DEFAULT;
    }

    function buildCookieTableHTML(cookies) {
        if (!cookies || cookies.length === 0) return '';

        var html = '<div class="beexy-consent-cookie-table-wrap">' +
            '<table class="beexy-consent-cookie-table">' +
            '<thead><tr>' +
            '<th>' + getText('cookieTable.name') + '</th>' +
            '<th>' + getText('cookieTable.purpose') + '</th>' +
            '<th>' + getText('cookieTable.duration') + '</th>' +
            '<th>' + getText('cookieTable.provider') + '</th>' +
            '</tr></thead><tbody>';

        var translate = (resolvedLang !== 'en');
        var durLex = getDurationLex();
        var localizeFn = function (s) { return translate ? localizeDuration(s, durLex) : s; };
        for (var i = 0; i < cookies.length; i++) {
            var c = cookies[i];
            var english = c.purpose || '';
            var purposeText, pidAttr = '';
            if (c.purposeKey) {
                /* Self-cookies (beexy_consent / beexy_geo): localized via getText
                   (lang files), with per-key English fallback built in. Not in the
                   OCD database, so they never carry a pid. */
                purposeText = getText(c.purposeKey) || english;
                /* Backlog 70: the region cookie's phone use is stated only where
                   the site ticks the switch (Beexy Transport formats phones). */
                if (c.name === GEO_COOKIE_NAME) {
                    purposeText = regionCookiePurpose(purposeText, getText('selfCookies.beexy_geo_phone') || EN_GEO_PHONE_SENTENCE, cfg.regionCookiePhoneUse);
                }
            } else {
                var pid = (translate && english) ? pidOf(english) : '';
                /* If translations already loaded (re-render path), use them; else emit
                   English now and let the data-pid patch upgrade it after the fetch. */
                purposeText = (pid && purposeTranslations && purposeTranslations[pid]) || english;
                pidAttr = pid ? ' data-pid="' + pid + '"' : '';
            }
            /* Backlog 70: the banner's own cookies state their real durations,
               worked out now that the region is known: the region's consent
               lifetime, and for beexy_geo two phases unless consent is written on
               load (then it has the lifetime from the first visit). */
            var durationText;
            if (c.purposeKey && c.name === GEO_COOKIE_NAME) {
                durationText = geoDurationText(GEO_COOKIE_EXPIRY, getConsentExpiry(),
                    writesConsentOnLoad(window.beexyConsentGtmManaged, getMode().showBanner, getEffectiveDefaults()),
                    getText('selfCookies.beexy_geo_duration'), localizeFn);
            } else if (c.purposeKey && c.name === CONSENT_COOKIE_NAME) {
                durationText = localizeFn(getConsentExpiry() + ' days');
            } else {
                durationText = localizeFn(keptAliveDuration(c.duration || '', isKeptAliveName(c.name), isIdentityPresent(), identityKeepDays()));
            }
            html += '<tr>' +
                '<td>' + (c.name || '') + '</td>' +
                '<td' + pidAttr + '>' + purposeText + '</td>' +
                '<td>' + durationText + '</td>' +
                '<td>' + (c.provider || '') + '</td>' +
                '</tr>';
        }

        html += '</tbody></table></div>';
        return html;
    }

    /* ═══════════════════════════════════════════════
       UNKNOWN COOKIES (BACKLOG #21, v1.4.0)
       Surfaces cookies actually present in document.cookie
       that are NOT in globalConfig.knownCookies, NOT in the
       Pro+ customCookies GTM table, and NOT the banner's own
       (beexy_consent, beexy_geo). Renders at the bottom of the
       Details tab so end users see proprietary / partner
       cookies the database does not yet classify.

       Limitation: runs once on banner init. Cookies set AFTER
       consent is granted by post-consent third-party scripts
       are NOT captured. document.cookie also only exposes
       first-party cookies (current registrable domain), so
       third-party cookies set by ad/analytics platforms with
       their own domain are NEVER visible here by design.
       ═══════════════════════════════════════════════ */

    function flattenKnownCookieNames(gc) {
        var patterns = [];
        var services = (gc && gc.knownCookies) || [];
        for (var i = 0; i < services.length; i++) {
            var cookies = services[i].cookies || [];
            for (var j = 0; j < cookies.length; j++) {
                var raw = cookies[j].name || '';
                if (!raw) continue;
                /* Escape regex specials EXCEPT '*' so '*' wildcards
                   in knownCookies (e.g. '_ga_*', 'intercom-id-*')
                   convert to '.*' after the escape pass. */
                var escaped = raw.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
                patterns.push(new RegExp('^' + escaped + '$'));
            }
        }
        return patterns;
    }

    function parseActualCookies() {
        var raw = document.cookie || '';
        if (!raw) return [];
        var parts = raw.split(';');
        var out = [];
        var seen = {};
        for (var i = 0; i < parts.length; i++) {
            var eq = parts[i].indexOf('=');
            var name = (eq > -1 ? parts[i].slice(0, eq) : parts[i]).trim();
            var rawVal = eq > -1 ? parts[i].slice(eq + 1).trim() : '';
            if (!name || seen[name]) continue;
            seen[name] = 1;
            /* Decode percent-encoded values. Some servers set values with
               literal '%' that aren't valid URI escape sequences (e.g.
               '%PROMO%' from legacy tracking); decodeURIComponent throws
               on those. Fall back to the raw string so the cookie still
               surfaces in the banner. */
            var val;
            try { val = decodeURIComponent(rawVal); } catch (e) { val = rawVal; }
            out.push({ name: name, value: val });
        }
        return out;
    }

    /* HTML escape for untrusted cookie name + value strings. Cookie names
       per RFC 6265 cannot contain HTML metacharacters; values CAN. Escape
       both before innerHTML insertion. NOT retrofitted into the known-
       cookie buildCookieTableHTML render path: those values come from
       trusted globalConfig + customCookies (site-owner controlled). */
    function escHTML(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
        });
    }

    function getUnknownCookies(actualCookies, knownPatterns, customList) {
        var ownNames = { };
        ownNames[CONSENT_COOKIE_NAME] = 1;
        ownNames[GEO_COOKIE_NAME] = 1;
        var customNames = {};
        for (var i = 0; i < (customList || []).length; i++) {
            var n = (customList[i].name || '').toLowerCase();
            if (n) customNames[n] = 1;
        }
        var unknown = [];
        outer: for (var k = 0; k < actualCookies.length; k++) {
            var c = actualCookies[k];
            if (ownNames[c.name]) continue;
            if (customNames[c.name.toLowerCase()]) continue;
            for (var p = 0; p < knownPatterns.length; p++) {
                if (knownPatterns[p].test(c.name)) continue outer;
            }
            unknown.push({ name: c.name, value: c.value });
        }
        return unknown;
    }

    function buildUnknownCookiesHTML(unknownList) {
        if (!unknownList || unknownList.length === 0) return '';
        var title = getText('unknownCookies.title');
        var intro = getText('unknownCookies.intro');
        var nameHdr = getText('cookieTable.name');
        var valueHdr = getText('cookieTable.value');
        var rows = '';
        for (var i = 0; i < unknownList.length; i++) {
            var nm = escHTML(unknownList[i].name);
            var fullVal = unknownList[i].value || '';
            /* Truncate to 40 chars to keep the table tidy; full value
               surfaces in the cell's title attribute on hover. Both
               cell text and title are HTML-escaped (cookie values are
               attacker-controllable input). */
            var shortVal = fullVal.length > 40 ? fullVal.slice(0, 40) + '...' : fullVal;
            var valCell = escHTML(shortVal);
            var valTitle = escHTML(fullVal);
            rows += '<tr><td>' + nm + '</td><td title="' + valTitle + '">' + valCell + '</td></tr>';
        }
        /* Renders as a 5th dropdown that visually matches the 4 category
           cards. Reuses beexy-consent-category / beexy-consent-category-header / beexy-consent-category-
           content classes so border, hover, expand chevron, and content
           padding stay consistent. No beexy-consent-category-controls block because
           unknown cookies have no consent toggle (they are observed, not
           controlled). The header click handler at the "Category headers"
           wiring section was extended to expand-on-any-click for headers
           that lack a toggle (no-toggle path), so the entire header acts
           as the expand/collapse trigger. */
        return (
            '<div class="beexy-consent-category beexy-consent-category--unknown">' +
                '<button class="beexy-consent-category-header">' +
                    '<div class="beexy-consent-category-info">' +
                        '<div class="beexy-consent-expand-icon"></div>' +
                        '<span class="beexy-consent-category-name">' + escHTML(title) + ' (' + unknownList.length + ')</span>' +
                    '</div>' +
                '</button>' +
                '<div class="beexy-consent-category-content">' +
                    '<p>' + escHTML(intro) + '</p>' +
                    '<div class="beexy-consent-cookie-table-wrap">' +
                        '<table class="beexy-consent-cookie-table">' +
                            '<thead><tr><th>' + escHTML(nameHdr) + '</th><th>' + escHTML(valueHdr) + '</th></tr></thead>' +
                            '<tbody>' + rows + '</tbody>' +
                        '</table>' +
                    '</div>' +
                '</div>' +
            '</div>'
        );
    }

    /* ═══════════════════════════════════════════════
       BUILD BANNER HTML
       Text and categories driven by globalConfig.
       Language resolved via resolveLanguage() with
       per-key English fallback.
       ═══════════════════════════════════════════════ */

    function getDnsmpiLinkHtml() {
        if (getModelName() !== 'opt-out-gpc') return '';
        return '<div class="beexy-consent-dnsmpi">' +
            '<button class="beexy-consent-dnsmpi-btn">' + getText('buttons.doNotSell') + '</button>' +
            '</div>';
    }

    /**
     * scopeBannerCss | host-CSS isolation (CI-2b, v1.x). Raises the banner
     * stylesheet's specificity by scoping every DIALOG rule under the banner id
     * (#beexyConsentBanner .x = specificity 1,1,0) so host rules without an id
     * (e.g. Elementor's `.kit button` = 0,1,1) can no longer win. Left
     * untouched: the scope id itself (already-scoped rules), the external
     * element ids (widget/overlay/container), :root / @import / @keyframes /
     * @font-face, and html-rooted rules. @media / @supports are recursed into.
     * String- and comment-aware. Pure; unit-tested in
     * test/unit/scopeBannerCss.{test,fixture}.js (mirror any change there in
     * the same commit).
     */
    function scopeBannerCss(css, scopeId, externalIds) {
        var leaveIds = [scopeId].concat(externalIds || []);
        var scopePrefix = '#' + scopeId;

        function isBoundary(ch) { return ch === undefined || ch === '' || !/[A-Za-z0-9_-]/.test(ch); }

        function startsWithLeaveId(c) {
            for (var k = 0; k < leaveIds.length; k++) {
                var tok = '#' + leaveIds[k];
                if (c.slice(0, tok.length) === tok && isBoundary(c.charAt(tok.length))) return true;
            }
            return false;
        }

        function scopeCore(c) {
            if (c === '') return c;
            if (startsWithLeaveId(c)) return c;
            if (/^html\b/.test(c) || /^:root\b/.test(c)) return c;
            if (/^\.beexy-consent-/.test(c)) return scopePrefix + ' ' + c;
            if (/^\.beexy-consent(?![\w-])/.test(c)) return c.replace(/^\.beexy-consent/, scopePrefix);
            if (c.charAt(0) === '#') return scopePrefix + ' ' + c;
            return c;
        }

        function skipString(s, i) {
            var q = s.charAt(i); i++;
            while (i < s.length) {
                if (s.charAt(i) === '\\') { i += 2; continue; }
                if (s.charAt(i) === q) return i + 1;
                i++;
            }
            return i;
        }
        function skipComment(s, i) {
            i += 2;
            while (i < s.length && !(s.charAt(i) === '*' && s.charAt(i + 1) === '/')) i++;
            return i + 2;
        }
        function readWsAndComments(s, i) {
            while (i < s.length) {
                if (/\s/.test(s.charAt(i))) { i++; continue; }
                if (s.charAt(i) === '/' && s.charAt(i + 1) === '*') { i = skipComment(s, i); continue; }
                break;
            }
            return i;
        }
        function findMatchingBrace(s, open) {
            var depth = 0, i = open;
            while (i < s.length) {
                var ch = s.charAt(i);
                if (ch === '"' || ch === "'") { i = skipString(s, i); continue; }
                if (ch === '/' && s.charAt(i + 1) === '*') { i = skipComment(s, i); continue; }
                if (ch === '{') depth++;
                else if (ch === '}') { depth--; if (depth === 0) return i; }
                i++;
            }
            return s.length - 1;
        }
        function findPreludeEnd(s, i) {
            while (i < s.length) {
                var ch = s.charAt(i);
                if (ch === '"' || ch === "'") { i = skipString(s, i); continue; }
                if (ch === '/' && s.charAt(i + 1) === '*') { i = skipComment(s, i); continue; }
                if (ch === '{' || ch === ';') return i;
                i++;
            }
            return s.length;
        }
        function atName(s, i) {
            var m = s.slice(i + 1).match(/^[A-Za-z-]+/);
            return m ? m[0].toLowerCase() : '';
        }

        function splitSelectorList(sel) {
            var parts = [], dp = 0, db = 0, i = 0, start = 0;
            while (i < sel.length) {
                var ch = sel.charAt(i);
                if (ch === '"' || ch === "'") { i = skipString(sel, i); continue; }
                if (ch === '/' && sel.charAt(i + 1) === '*') { i = skipComment(sel, i); continue; }
                if (ch === '(') dp++;
                else if (ch === ')') dp--;
                else if (ch === '[') db++;
                else if (ch === ']') db--;
                else if (ch === ',' && dp === 0 && db === 0) { parts.push(sel.slice(start, i)); start = i + 1; }
                i++;
            }
            parts.push(sel.slice(start));
            return parts;
        }

        function scopeSelector(sel) {
            var parts = splitSelectorList(sel);
            for (var i = 0; i < parts.length; i++) {
                var seg = parts[i];
                var lead = seg.match(/^(?:\s|\/\*[\s\S]*?\*\/)*/)[0];
                var rest = seg.slice(lead.length);
                var trail = rest.match(/\s*$/)[0];
                var core = rest.slice(0, rest.length - trail.length);
                parts[i] = lead + scopeCore(core) + trail;
            }
            return parts.join(',');
        }

        function scopeBlock(s) {
            var out = '', i = 0, n = s.length;
            while (i < n) {
                var j = readWsAndComments(s, i);
                out += s.slice(i, j); i = j;
                if (i >= n) break;
                if (s.charAt(i) === '@') {
                    var name = atName(s, i);
                    var pe = findPreludeEnd(s, i);
                    if (pe >= n || s.charAt(pe) === ';') {
                        var end = pe < n ? pe + 1 : n;
                        out += s.slice(i, end); i = end;
                    } else {
                        var be = findMatchingBrace(s, pe);
                        if (name === 'media' || name === 'supports' || name === 'document' || name === 'container') {
                            out += s.slice(i, pe + 1) + scopeBlock(s.slice(pe + 1, be)) + '}';
                        } else {
                            out += s.slice(i, be + 1);
                        }
                        i = be + 1;
                    }
                } else {
                    var pe2 = findPreludeEnd(s, i);
                    if (pe2 >= n || s.charAt(pe2) !== '{') { out += s.slice(i); break; }
                    var be2 = findMatchingBrace(s, pe2);
                    out += scopeSelector(s.slice(i, pe2)) + s.slice(pe2, be2 + 1);
                    i = be2 + 1;
                }
            }
            return out;
        }

        return scopeBlock(css);
    }

    function createBannerHTML() {
        var defaults = getEffectiveDefaults();
        var model = getMode();

        /* Color computation for dynamic theming */
        var pRgb = hexToRgb(cfg.primaryColor);
        var tRgb = hexToRgb(cfg.textColor);
        var bRgb = hexToRgb(cfg.bgColor);
        function pRgba(o) { return 'rgba(' + pRgb[0] + ',' + pRgb[1] + ',' + pRgb[2] + ',' + o + ')'; }
        function tRgba(o) { return 'rgba(' + tRgb[0] + ',' + tRgb[1] + ',' + tRgb[2] + ',' + o + ')'; }
        /* Auto-compute button text: white on dark primary, black on light primary.
           Override with cfg.buttonTextColor if set (not 'auto'). */
        var btnText = cfg.buttonTextColor !== 'auto'
            ? cfg.buttonTextColor
            : (getLuma(pRgb) < 0.5 ? '#ffffff' : '#000000');
        /* Outline color: custom buttonTextColor for outline buttons, or primary when auto */
        var btnOutline = cfg.buttonTextColor !== 'auto' ? cfg.buttonTextColor : cfg.primaryColor;
        var oRgb = hexToRgb(btnOutline);
        function oRgba(o) { return 'rgba(' + oRgb[0] + ',' + oRgb[1] + ',' + oRgb[2] + ',' + o + ')'; }
        /* Widget colors and the "on" knob per template choice (1.17.0). Built per:
           docs/superpowers/plans/2026-12-09-banner-design-choices-build.md */
        var widgetPair = widgetColorPair(cfg.widgetColorMode, {
            primary: cfg.primaryColor, bg: cfg.bgColor, text: cfg.textColor, btnText: btnText,
            widgetBg: cfg.widgetBgColor, widgetContent: cfg.widgetContentColor
        });
        var knobOn = knobOnColor(cfg.knobColor, cfg.bgColor);
        var primaryDark = 'rgb(' +
            Math.max(0, Math.round(pRgb[0] * 0.82)) + ',' +
            Math.max(0, Math.round(pRgb[1] * 0.82)) + ',' +
            Math.max(0, Math.round(pRgb[2] * 0.82)) + ')';
        /* Surface intensity: how much the bg shifts for tabs/category headers.
           Direction is always luminance-aware: light bg → darken, dark bg → lighten.
           Presets control magnitude only. Auto picks both magnitude and direction. */
        /* Widget glow: content color on dark widget bg (bright glow), widget bg on light (dark shadow) */
        /* The shade as numbers (1.19.0), so the readability check can measure on it; the
           string is the same as before. Built per:
           docs/superpowers/plans/2026-12-21-button-contrast-build.md */
        var sRgb = surfaceShade(bRgb, cfg.surfaceIntensity);
        var surface = 'rgb(' + sRgb[0] + ',' + sRgb[1] + ',' + sRgb[2] + ')';

        var privacyLink = cfg.privacyPolicyUrl
            ? ' ' + getText('about.privacyLink').replace('{link}', '<a href="' + cfg.privacyPolicyUrl + '" target="_blank" rel="noopener" style="color:var(--beexy-consent-text) !important;text-decoration:underline;">' + getText('about.privacyLinkText') + '</a>')
            : '';

        /* shouldShowController | logic-identical companion in
           test/unit/shouldShowController.fixture.js; keep the two in sync.
           Shows the data-controller sentence only when a name is set AND the
           hide toggle is not strictly true (absent => shown, backward-compatible). */
        function shouldShowController(dataController, hideDataController) {
            return !!dataController && hideDataController !== true;
        }

        var controllerText = shouldShowController(cfg.dataController, cfg.hideDataController)
            ? '<p class="beexy-consent-text" style="margin-top:12px;">' + getText('about.controllerText').replace('{controller}', '<strong>' + cfg.dataController + '</strong>') + privacyLink + '</p>'
            : (privacyLink ? '<p class="beexy-consent-text" style="margin-top:12px;">' + privacyLink.substring(1) + '</p>' : '');

        /* F2 perimeter disclosure (HD-0003-12, multi-domain increment 1).
           Built per: docs/superpowers/plans/2026-10-07-f2-perimeter-disclosure.md
           formatPerimeterDomains | logic-identical companion in
           test/unit/perimeterDisclosure.fixture.js. Keep the two in sync.
           Turns the siblingDomains SIMPLE_TABLE rows into the comma-separated
           perimeter list. Empty => no perimeter line, so single-domain installs
           (no siblingDomains configured) behave exactly as before F2.
           1.15.1 (operator decision 2026-11-19): drawn on the About tab only, and in
           every language (about.perimeterText in all 32 language files).
           Built per: docs/superpowers/plans/2026-11-19-perimeter-line-1.15.1-build.md */
        function formatPerimeterDomains(siblingDomains) {
            if (!Array.isArray(siblingDomains)) return '';
            var seen = {};
            var out = [];
            for (var i = 0; i < siblingDomains.length; i++) {
                var row = siblingDomains[i];
                if (!row || typeof row.domain !== 'string') continue;
                var d = row.domain.trim();
                if (!d) continue;
                var key = d.toLowerCase();
                if (seen[key]) continue;
                seen[key] = true;
                out.push(d);
            }
            return out.join(', ');
        }

        var perimeterDomainList = formatPerimeterDomains(window.beexyConsentSiblingDomains);
        var perimeterText = perimeterDomainList
            ? '<p class="beexy-consent-text beexy-consent-perimeter" style="margin-top:12px;">' + getText('about.perimeterText').replace('{domains}', '<strong>' + perimeterDomainList + '</strong>') + '</p>'
            : '';

        /* Features link (BACKLOG #4). Small inline link in the About panel,
           below the title and above the description. Hidden gracefully when
           globalConfig.featuresLinkUrl is empty (e.g. config not yet updated). */
        var featuresLinkHtml = globalConfig.featuresLinkUrl
            ? '<a class="beexy-consent-features-link" href="' + globalConfig.featuresLinkUrl + '" target="_blank" rel="noopener noreferrer">' + getText('about.featuresLinkText') + '</a>'
            : '';

        /* Button config: determines which buttons appear on Consent and About panels */
        var btnConfig = getButtonConfig();
        var consentButtons = '';
        if (btnConfig === 'full') {
            consentButtons =
                '<button class="beexy-consent-btn beexy-consent-accept-btn">' + getText('buttons.allowAll') + '</button>' +
                '<button class="beexy-consent-btn' + (cfg.customizeButtonStyle === 'outline' ? ' beexy-consent-btn-secondary' : '') + ' beexy-consent-customize-btn">' + getText('buttons.customize') + '</button>' +
                '<button class="beexy-consent-btn beexy-consent-deny-btn">' + getText('buttons.denyAll') + '</button>';
        } else if (btnConfig === 'accept-manage') {
            consentButtons =
                '<button class="beexy-consent-btn beexy-consent-accept-btn">' + getText('buttons.allowAll') + '</button>' +
                '<button class="beexy-consent-btn beexy-consent-btn-secondary beexy-consent-customize-btn">' + getText('buttons.managePreferences') + '</button>';
        } else if (btnConfig === 'notice') {
            consentButtons =
                '<button class="beexy-consent-btn beexy-consent-accept-btn">' + getText('buttons.allowAll') + '</button>';
        }

        /* Font: a name alone, a self-hosted stylesheet, or the system stack.
           A font installed on visitors' devices (Arial, Verdana, Georgia,
           Times New Roman, Courier New, Trebuchet MS) works with only
           window.beexyConsentFontFamily set (since 1.17.2). Any other family
           (e.g. Inter) also needs window.beexyConsentFontUrl, a self-hosted CSS.
           A URL with no family name requests "Plus Jakarta Sans", for backwards
           compatibility. Do NOT use Google Fonts directly | sends user IP
           to Google before consent. */
        var fontCSS = cfg.fontUrl ? '@import url("' + cfg.fontUrl + '");' : '';
        var fontFamily = resolveFontStack(cfg.fontUrl, cfg.fontFamily);

        /* Corner radius presets: [banner, buttons/tabs, tab pills] */
        var radiusMap = { pill: ['40px', '24px', '20px'], rounded: ['20px', '12px', '9px'], soft: ['8px', '6px', '4px'], sharp: ['2px', '2px', '1px'] };
        var radii = radiusMap[cfg.cornerStyle] || radiusMap.rounded;

        /* Readable colors (1.19.0, backlog 112 and 113): one choice per part, made once,
           before the styles are written. Only hex colors are measured (the template sends
           hex only); any other value leaves every part as before. Built per:
           docs/superpowers/plans/2026-12-21-button-contrast-build.md */
        var readable = isHexColor(cfg.primaryColor) && isHexColor(cfg.bgColor) && isHexColor(cfg.textColor) && isHexColor(btnOutline)
            ? readableColors({
                primary: pRgb, bg: bRgb, text: tRgb, outline: oRgb, surface: sRgb,
                buttonStyle: cfg.buttonStyle,
                customizeRule: btnConfig === 'full' && cfg.customizeButtonStyle === 'outline',
                secondaryRule: btnConfig !== 'full'
            })
            : {};
        if (window.beexyConsentEnableDebugLogging) {
            var readableLines = readableChanges(readable);
            if (readableLines.length > 0) {
                console.groupCollapsed('[Beexy Consent] Colors adjusted for readability');
                for (var rl = 0; rl < readableLines.length; rl++) console.log(readableLines[rl]);
                console.groupEnd();
            }
        }
        var textVar = 'var(--beexy-consent-text)';
        var customizeColor = solidCss(readable.customize, 'var(--beexy-consent-primary)', textVar);
        var outlineBtnColor = solidCss(readable.outlineButtons, 'var(--beexy-consent-btn-outline)', textVar);
        var outlineTabColor = solidCss(readable.outlineActiveTab, 'var(--beexy-consent-btn-outline)', textVar);
        var closeColor = solidCss(readable.closeX, 'var(--beexy-consent-primary)', textVar);
        var linkColor = solidCss(readable.featuresLink, 'var(--beexy-consent-primary)', textVar);
        var ringColor = solidCss(readable.focusRing, cfg.primaryColor, cfg.textColor);

        var css = '' +
            fontCSS +

            ':root {' +
                '--beexy-consent-bg: ' + cfg.bgColor + ';' +
                '--beexy-consent-btn-text: ' + btnText + ';' +
                '--beexy-consent-btn-outline: ' + btnOutline + ';' +
                '--beexy-consent-border-width: ' + cfg.borderWidth + ';' +
                '--beexy-consent-primary: ' + cfg.primaryColor + ';' +
                '--beexy-consent-text: ' + cfg.textColor + ';' +
                '--beexy-consent-surface: ' + surface + ';' +
                '--beexy-consent-primary-dark: ' + primaryDark + ';' +
                '--beexy-consent-text-dim: ' + dimRgbaCss(readable.textDim, tRgb, 0.7) + ';' +
                '--beexy-consent-tab-dim: ' + dimRgbaCss(readable.tabDim, tRgb, 0.7) + ';' +
                '--beexy-consent-border: ' + tRgba(0.12) + ';' +
                '--beexy-consent-border-hover: ' + tRgba(0.22) + ';' +
                '--beexy-consent-radius: ' + radii[0] + ';' +
                '--beexy-consent-radius-inner: ' + radii[1] + ';' +
                '--beexy-consent-radius-sm: ' + radii[2] + ';' +
                '--beexy-consent-font: ' + fontFamily + ';' +
                '--beexy-consent-widget-bg: ' + widgetPair[0] + ';' +
                '--beexy-consent-widget-content: ' + widgetPair[1] + ';' +
                /* Desktop banner density tokens (BACKLOG #14, v1.3.0).
                   Defaults = spacious so pre-v1.3.0 visuals are preserved.
                   JS applies compact / standard overrides via setProperty
                   after the shell mounts. Active above 600px viewport.
                   Mobile (--beexy-consent-md-*) is declared below and
                   active inside @media (max-width: 600px). v1.5.0+. */
                '--beexy-consent-d-banner-width: 900px;' +
                '--beexy-consent-d-pad-y: 24px;' +
                '--beexy-consent-d-pad-x: 28px;' +
                '--beexy-consent-d-pad-y-sm: 16px;' +
                '--beexy-consent-d-pad-x-sm: 18px;' +
                '--beexy-consent-d-title-size: 22px;' +
                '--beexy-consent-d-title-mb: 12px;' +
                '--beexy-consent-d-body-size: 14px;' +
                '--beexy-consent-d-body-lh: 1.7;' +
                '--beexy-consent-d-tab-margin-y: 20px;' +
                '--beexy-consent-d-tab-margin-x: 28px;' +
                '--beexy-consent-d-tab-pad: 4px;' +
                '--beexy-consent-d-tab-gap: 4px;' +
                '--beexy-consent-d-tab-btn-pad-y: 10px;' +
                '--beexy-consent-d-tab-btn-pad-x: 14px;' +
                '--beexy-consent-d-cat-mb: 10px;' +
                '--beexy-consent-d-action-pad-t: 20px;' +
                '--beexy-consent-d-action-pad-b: 28px;' +
                '--beexy-consent-d-action-gap: 10px;' +
                '--beexy-consent-d-btn-pad-y: 14px;' +
                '--beexy-consent-d-btn-pad-x: 22px;' +
                '--beexy-consent-d-btn-size: 14px;' +
                '--beexy-consent-d-logo-h: 36px;' +
                '--beexy-consent-d-badge-h: 20px;' +
                '--beexy-consent-d-content-mh: 445px;' +
                /* Mobile banner density tokens (BACKLOG #17, v1.5.0).
                   Defaults = spacious so undefined / Basic / pre-upgrade
                   Pro+ render byte-for-byte vs pre-v1.5.0 where mapped.
                   Five previously-inherited rules (.header pad-y,
                   .content pad-y, .tabs margin-top, .tab padding x/y)
                   intentionally tighten by 2-3px per spec table. JS
                   applies compact / standard overrides via setProperty
                   after the shell mounts. Active inside @media
                   (max-width: 600px). Landscape emergency block
                   (@media max-height: 500px) is NOT density-aware. */
                '--beexy-consent-md-shell-margin: 8px;' +
                '--beexy-consent-md-pad-y: 21px;' +
                '--beexy-consent-md-pad-x: 20px;' +
                '--beexy-consent-md-pad-b-actions: 24px;' +
                '--beexy-consent-md-title-size: 20px;' +
                '--beexy-consent-md-title-mb: 12px;' +
                '--beexy-consent-md-body-size: 14px;' +
                '--beexy-consent-md-body-lh: 1.7;' +
                '--beexy-consent-md-tab-margin-y: 17px;' +
                '--beexy-consent-md-tab-margin-x: 20px;' +
                '--beexy-consent-md-tab-btn-pad-y: 11px;' +
                '--beexy-consent-md-tab-btn-pad-x: 12px;' +
                '--beexy-consent-md-tab-btn-size: 12px;' +
                '--beexy-consent-md-action-gap: 10px;' +
                '--beexy-consent-md-btn-pad-y: 16px;' +
                '--beexy-consent-md-btn-pad-x: 22px;' +
                '--beexy-consent-md-btn-size: 15px;' +
                '--beexy-consent-md-logo-h: 30px;' +
                '--beexy-consent-md-badge-h: 16px;' +
            '}' +

            '#' + cfg.overlayId + ' {' +
                'position: fixed;' +
                'top: 0; left: 0;' +
                'width: 100%; height: 100%;' +
                'background: ' + overlayTint(cfg.overlayColor, pRgb, tRgb, bRgb) + ' !important;' +
                '-webkit-backdrop-filter: blur(4px);' +
                'backdrop-filter: blur(4px);' +
                'z-index: 2147483646;' +
                'display: none;' +
            '}' +

            /* CSS isolation (CI-2). scopeBannerCss id-scopes these selectors so
               they outrank host rules that lack an id; all:revert then strips
               host non-important styling (now that it wins on specificity); the
               font-family !important pin blocks host inheritance + host
               !important on the one property that is safe to force banner-wide.
               color / line-height / letter-spacing vary per element and are
               pinned on their own rules, not here. */
            '.beexy-consent, .beexy-consent *, .beexy-consent *::before, .beexy-consent *::after {' +
                'all: revert;' +
                'box-sizing: border-box;' +
                'font-family: var(--beexy-consent-font) !important;' +
            '}' +

            '.beexy-consent {' +
                'text-align: left;' +
                'color: var(--beexy-consent-text);' +
                'font-size: 16px;' +
                'line-height: 1.5;' +
                'letter-spacing: normal;' +
                'word-spacing: normal;' +
                'text-transform: none;' +
                'text-indent: 0;' +
                'white-space: normal;' +
                'font-style: normal;' +
                'font-weight: 400;' +
                'text-decoration: none;' +
                'visibility: visible;' +
                'direction: ltr;' +
                'position: fixed;' +
                'top: 50%; left: 50%;' +
                'transform: translate(-50%, -50%);' +
                'width: var(--beexy-consent-d-banner-width);' +
                'max-width: calc(100vw - 32px);' +
                'max-height: calc(100dvh - 32px);' +
                'background: var(--beexy-consent-bg) !important;' +
                'border-radius: var(--beexy-consent-radius);' +
                'border: 1px solid var(--beexy-consent-border);' +
                'font-family: var(--beexy-consent-font);' +
                'z-index: 2147483647;' +
                /* overflow:clip + overflow-clip-margin allows focus rings on
                   edge-adjacent children to render outside the banner without
                   being clipped. overflow:hidden retained as fallback for
                   pre-2021 browsers (Chrome <90 / Firefox <102 / Safari <16.4). */
                'overflow: hidden;' +
                'overflow: clip;' +
                'overflow-clip-margin: 8px;' +
                'display: flex;' +
                'flex-direction: column;' +
                'animation: beexyConsentPop 0.5s cubic-bezier(0.16, 1, 0.3, 1);' +
                'box-shadow: 0 0 0 1px ' + pRgba(0.06) + ', 0 40px 80px ' + pRgba(0.18) + ', 0 0 80px rgba(239,35,60,0.06);' +
            '}' +

            '@keyframes beexyConsentPop {' +
                'from { transform: translate(-50%, -46%) scale(0.96); opacity: 0; }' +
                'to { transform: translate(-50%, -50%) scale(1); opacity: 1; }' +
            '}' +

            /* Mobile-only mount animation (BACKLOG #17 / v1.5.2). Preserves
               translateX(-50%) horizontal centering throughout, animates only
               scale + opacity. The desktop keyframe assumes
               translate(-50%, -50%) and would cause a 500ms upward jump on
               mobile where the banner is bottom-anchored. */
            '@keyframes beexyConsentPopMobile {' +
                'from { transform: translateX(-50%) scale(0.96); opacity: 0; }' +
                'to { transform: translateX(-50%) scale(1); opacity: 1; }' +
            '}' +

            '.beexy-consent-header {' +
                'padding: var(--beexy-consent-d-pad-y) var(--beexy-consent-d-pad-x) 0 var(--beexy-consent-d-pad-x);' +
                'display: flex;' +
                'align-items: center;' +
                'justify-content: space-between;' +
                'flex-shrink: 0;' +
            '}' +
            '.beexy-consent-logo-img {' +
                'height: var(--beexy-consent-d-logo-h);' +
                'width: auto;' +
                'object-fit: contain;' +
            '}' +
            '.beexy-consent-header-right {' +
                'display: flex;' +
                'align-items: center;' +
                'gap: 12px;' +
                'margin-left: auto;' +
            '}' +
            '.beexy-consent-badge {' +
                'display: flex;' +
                'flex-direction: column;' +
                'align-items: flex-end;' +
                'text-decoration: none;' +
                'gap: 2px;' +
                'flex-shrink: 0;' +
            '}' +
            '.beexy-consent-badge-text {' +
                'font-size: 9px;' +
                dimOpacityCss(readable.badge, 0.6) +
                'line-height: 1;' +
                'font-family: var(--beexy-consent-font);' +
            '}' +
            '.beexy-consent-badge-logo {' +
                'height: var(--beexy-consent-d-badge-h);' +
                'width: auto;' +
                'object-fit: contain;' +
            '}' +
            '.beexy-consent-badge-mono {' +
                'display: inline-block;' +
                'width: 60px;' +
                'background-color: var(--beexy-consent-text);' +
                '-webkit-mask-size: contain;' +
                'mask-size: contain;' +
                '-webkit-mask-repeat: no-repeat;' +
                'mask-repeat: no-repeat;' +
                '-webkit-mask-position: center;' +
                'mask-position: center;' +
            '}' +

            '.beexy-consent-close-btn {' +
                'width: 32px;' +
                'height: 32px;' +
                'border: none;' +
                'background: transparent;' +
                'border-radius: 50%;' +
                'cursor: pointer;' +
                'position: relative;' +
                'transition: background 0.2s ease;' +
                'flex-shrink: 0;' +
            '}' +
            '.beexy-consent-close-btn:hover {' +
                'background: ' + pRgba(0.08) + ';' +
            '}' +
            '.beexy-consent-close-btn::before, .beexy-consent-close-btn::after {' +
                'content: "";' +
                'position: absolute;' +
                'top: 50%; left: 50%;' +
                'width: 16px; height: 2px;' +
                'background: ' + closeColor + ';' +
                'border-radius: 1px;' +
            '}' +
            '.beexy-consent-close-btn::before { transform: translate(-50%, -50%) rotate(45deg); }' +
            '.beexy-consent-close-btn::after { transform: translate(-50%, -50%) rotate(-45deg); }' +

            '.beexy-consent-tabs {' +
                'display: flex;' +
                'flex-shrink: 0;' +
                'margin: var(--beexy-consent-d-tab-margin-y) var(--beexy-consent-d-tab-margin-x) 0;' +
                'background: var(--beexy-consent-surface);' +
                'border-radius: var(--beexy-consent-radius-inner);' +
                'padding: var(--beexy-consent-d-tab-pad);' +
                'gap: var(--beexy-consent-d-tab-gap);' +
                'border: 1px solid var(--beexy-consent-border);' +
            '}' +
            '.beexy-consent-tab {' +
                'flex: 1;' +
                'padding: var(--beexy-consent-d-tab-btn-pad-y) var(--beexy-consent-d-tab-btn-pad-x);' +
                'border: none;' +
                'background: var(--beexy-consent-surface);' +
                'font-family: var(--beexy-consent-font);' +
                'font-size: 13px;' +
                'font-weight: 500;' +
                'color: var(--beexy-consent-tab-dim);' +
                'cursor: pointer;' +
                'border-radius: var(--beexy-consent-radius-sm);' +
                'transition: background 0.2s ease;' +
                'letter-spacing: 0.3px;' +
            '}' +
            '.beexy-consent-tab:hover { background: ' + tintCss(readable.tabDim, pRgba(0.12)) + '; }' +
            '.beexy-consent-tab.beexy-consent-active {' +
                'background: var(--beexy-consent-primary);' +
                'color: var(--beexy-consent-btn-text);' +
                'box-shadow: 0 2px 8px ' + pRgba(0.25) + ';' +
            '}' +

            /* Outline mode: active tab also outlined */
            (cfg.buttonStyle === 'outline'
                ? '.beexy-consent-tab.beexy-consent-active {' +
                      'background: transparent;' +
                      'color: ' + outlineTabColor + ';' +
                      'border: var(--beexy-consent-border-width) solid ' + outlineTabColor + ';' +
                      'box-shadow: none;' +
                  '}'
                : cfg.buttonStyle === 'filled-outline'
                ? '.beexy-consent-tab.beexy-consent-active {' +
                      'border: var(--beexy-consent-border-width) solid var(--beexy-consent-btn-text);' +
                  '}'
                : ''
            ) +

            /* CI-2d (host !important defense). Tabs are <button>, so a host
               `button { … !important }` repaints the whole nav bar. Re-pin the
               tab surface/text/casing (inactive) and the active-tab bg/text
               with !important. Values mirror the tab rules above. */
            (function () {
                var aBg = cfg.buttonStyle === 'outline' ? 'transparent' : 'var(--beexy-consent-primary)';
                var aFg = cfg.buttonStyle === 'outline' ? outlineTabColor : 'var(--beexy-consent-btn-text)';
                return '.beexy-consent-tab {' +
                        'background: var(--beexy-consent-surface) !important;' +
                        'color: var(--beexy-consent-tab-dim) !important;' +
                        'text-transform: none !important;' +
                    '}' +
                    '.beexy-consent-tab.beexy-consent-active {' +
                        'background: ' + aBg + ' !important;' +
                        'color: ' + aFg + ' !important;' +
                    '}';
            })() +

            '.beexy-consent-content {' +
                'padding: var(--beexy-consent-d-pad-y) var(--beexy-consent-d-pad-x);' +
                'min-height: 0;' +
                'max-height: var(--beexy-consent-d-content-mh);' +
                'overflow-y: auto;' +
                'overscroll-behavior: contain;' +
                'flex: 1;' +
            '}' +
            '.beexy-consent-content::-webkit-scrollbar { width: 4px; }' +
            '.beexy-consent-content::-webkit-scrollbar-track { background: transparent; }' +
            '.beexy-consent-content::-webkit-scrollbar-thumb { background: var(--beexy-consent-border); border-radius: 4px; }' +

            '.beexy-consent-title {' +
                'font-family: var(--beexy-consent-font);' +
                'font-size: var(--beexy-consent-d-title-size);' +
                'font-weight: 700;' +
                'color: var(--beexy-consent-text) !important;' + /* CI-2d: beat host h1-6{color!important} */
                'margin-bottom: var(--beexy-consent-d-title-mb);' +
                'letter-spacing: -0.3px;' +
                'line-height: 1.2;' +
            '}' +
            '.beexy-consent-text {' +
                'font-size: var(--beexy-consent-d-body-size);' +
                'line-height: var(--beexy-consent-d-body-lh);' +
                'color: var(--beexy-consent-text-dim) !important;' + /* CI-2d: beat host p{color!important} */
                'margin-bottom: 0;' +
            '}' +

            /* Features link (BACKLOG #4). Small inline link in About panel
               below the title, above the description. Picks up client
               primary color so branding flows automatically. */
            '.beexy-consent-features-link {' +
                'display: block;' +
                'line-height: 1;' +
                'margin: 0 0 8px;' +
                'font-family: var(--beexy-consent-font);' +
                'font-size: 12px;' +
                'color: ' + linkColor + ' !important;' + /* CI-2d: beat host a{color!important} */
                'text-decoration: none;' +
                'font-weight: 600;' +
                'letter-spacing: 0.2px;' +
            '}' +
            /* Scope: when title is inside #aboutPanel, override the
               density-aware bottom margin to a small fixed 4px so the
               Legal details link sits tight under it. Consent/Details
               panel titles are unaffected (they have no link below). */
            '#aboutPanel .beexy-consent-title { margin-bottom: 4px; }' +
            '.beexy-consent-features-link:hover {' +
                'text-decoration: underline;' +
            '}' +
            '.beexy-consent-features-link:focus-visible {' +
                'outline: 2px solid ' + ringColor + ';' +
                'outline-offset: 2px;' +
                'border-radius: 2px;' +
            '}' +

            '.beexy-consent-category {' +
                'margin-bottom: var(--beexy-consent-d-cat-mb);' +
                'border: 1px solid var(--beexy-consent-border);' +
                'border-radius: var(--beexy-consent-radius-inner);' +
                'overflow: hidden;' +
                'transition: border-color 0.2s ease;' +
            '}' +
            '.beexy-consent-category:hover { border-color: var(--beexy-consent-border-hover); }' +
            '.beexy-consent-category-header {' +
                'display: flex;' +
                'align-items: center;' +
                'justify-content: space-between;' +
                'padding: var(--beexy-consent-d-pad-y-sm) var(--beexy-consent-d-pad-x-sm);' +
                'background: var(--beexy-consent-surface);' +
                'cursor: pointer;' +
                'border: none;' +
                'width: 100%;' +
                'text-align: left;' +
                'font-family: var(--beexy-consent-font);' +
                'transition: background 0.2s ease;' +
            '}' +
            '.beexy-consent-category-header:hover { background: ' + pRgba(0.12) + '; }' +
            '.beexy-consent-category-info {' +
                'display: flex;' +
                'align-items: center;' +
                'gap: 12px;' +
                'flex: 1;' +
            '}' +
            '.beexy-consent-category-name {' +
                'font-family: var(--beexy-consent-font);' +
                'font-weight: 600;' +
                'font-size: 14px;' +
                'color: var(--beexy-consent-text);' +
                'letter-spacing: 0.2px;' +
            '}' +
            '.beexy-consent-category-controls {' +
                'display: flex;' +
                'align-items: center;' +
                'gap: 14px;' +
            '}' +

            '.beexy-consent-toggle {' +
                'position: relative;' +
                'width: 44px; height: 24px;' +
                'background: ' + pRgba(0.2) + ';' +
                'border-radius: 12px;' +
                'transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);' +
                'cursor: pointer;' +
                'flex-shrink: 0;' +
                'border: 1px solid var(--beexy-consent-border);' +
            '}' +
            '.beexy-consent-toggle.beexy-consent-active {' +
                'background: var(--beexy-consent-primary);' +
                'border-color: ' + pRgba(0.3) + ';' +
                'box-shadow: 0 0 14px ' + pRgba(0.2) + ';' +
            '}' +
            '.beexy-consent-toggle::after {' +
                'content: "";' +
                'position: absolute;' +
                'top: 2px; left: 2px;' +
                'width: 18px; height: 18px;' +
                'background: var(--beexy-consent-surface);' +
                'border-radius: 50%;' +
                'transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);' +
                'box-shadow: 0 1px 4px rgba(0,0,0,0.15);' +
            '}' +
            '.beexy-consent-toggle.beexy-consent-active::after {' +
                'transform: translateX(20px);' +
                'background: var(--beexy-consent-btn-text);' +
            '}' +
            (cfg.buttonStyle === 'outline'
                ? '.beexy-consent-toggle.beexy-consent-active::after { background: var(--beexy-consent-bg); }'
                : ''
            ) +
            (knobOn ? '.beexy-consent-toggle.beexy-consent-active::after { background: ' + knobOn + '; }' : '') +
            '.beexy-consent-toggle.beexy-consent-disabled {' +
                'opacity: 0.4;' +
                'cursor: not-allowed;' +
            '}' +

            '.beexy-consent-expand-icon {' +
                'width: 8px; height: 8px;' +
                'border: 1.5px solid var(--beexy-consent-tab-dim);' +
                'border-right: none;' +
                'border-top: none;' +
                'transform: rotate(-45deg);' +
                'transition: transform 0.3s ease;' +
                'flex-shrink: 0;' +
            '}' +
            '.beexy-consent-category.expanded .beexy-consent-expand-icon { transform: rotate(135deg); }' +

            '.beexy-consent-category-content {' +
                'padding: var(--beexy-consent-d-pad-y-sm) var(--beexy-consent-d-pad-x-sm);' +
                'background: var(--beexy-consent-bg) !important;' +
                'border-top: 1px solid var(--beexy-consent-border);' +
                'display: none;' +
            '}' +
            '.beexy-consent-category.expanded .beexy-consent-category-content { display: block; }' +
            '.beexy-consent-category-content p {' +
                'font-size: 13px;' +
                'line-height: 1.6;' +
                'color: var(--beexy-consent-text-dim);' +
                'margin: 0;' +
            '}' +

            '.beexy-consent-cookie-table-wrap {' +
                'overflow-x: auto;' +
                'margin-top: 12px;' +
                '-webkit-overflow-scrolling: touch;' +
            '}' +
            '.beexy-consent-cookie-table {' +
                'width: 100%;' +
                'border-collapse: collapse;' +
                'font-size: 12px;' +
                'font-family: var(--beexy-consent-font);' +
                'color: var(--beexy-consent-text-dim);' +
                'line-height: 1.5;' +
            '}' +
            '.beexy-consent-cookie-table th {' +
                'text-align: left;' +
                'font-weight: 600;' +
                'font-size: 11px;' +
                'text-transform: uppercase;' +
                'letter-spacing: 0.3px;' +
                'color: var(--beexy-consent-text);' +
                'padding: 8px 10px;' +
                'border-bottom: 2px solid var(--beexy-consent-border);' +
                'white-space: nowrap;' +
            '}' +
            '.beexy-consent-cookie-table td {' +
                'padding: 6px 10px;' +
                'border-bottom: 1px solid var(--beexy-consent-border);' +
                'vertical-align: top;' +
            '}' +
            '.beexy-consent-cookie-table tr:last-child td {' +
                'border-bottom: none;' +
            '}' +
            '.beexy-consent-cookie-table td:first-child {' +
                'font-family: monospace, var(--beexy-consent-font);' +
                'font-size: 11px;' +
                'white-space: nowrap;' +
            '}' +

            '.beexy-consent-actions {' +
                'padding: var(--beexy-consent-d-action-pad-t) var(--beexy-consent-d-pad-x) var(--beexy-consent-d-action-pad-b);' +
                'display: flex;' +
                /* Allow all stands first in the code: row-reverse puts it on the right,
                   row on the left (1.18.0). Narrow screens stack the row below. */
                'flex-direction: ' + (cfg.allowAllPosition === 'left' ? 'row' : 'row-reverse') + ';' +
                'gap: var(--beexy-consent-d-action-gap);' +
                'flex-shrink: 0;' +
            '}' +
            /* Button base, shared by all styles */
            '.beexy-consent-btn {' +
                'flex: 1;' +
                'padding: var(--beexy-consent-d-btn-pad-y) var(--beexy-consent-d-btn-pad-x);' +
                'border-radius: var(--beexy-consent-radius-inner);' +
                'font-family: var(--beexy-consent-font);' +
                'font-weight: 600;' +
                'font-size: var(--beexy-consent-d-btn-size);' +
                'cursor: pointer;' +
                'transition: all 0.25s ease;' +
                'letter-spacing: 0.3px;' +
                'border: var(--beexy-consent-border-width) solid transparent;' +
            '}' +
            '.beexy-consent-btn:disabled {' +
                'opacity: 0.35;' +
                'cursor: default;' +
                'pointer-events: none;' +
            '}' +

            /* Button style variants */
            (cfg.buttonStyle === 'outline'
                /* Outline: outline-colored border + text, transparent bg */
                ? '.beexy-consent-btn {' +
                      'background: transparent;' +
                      'color: ' + outlineBtnColor + ';' +
                      'border-color: ' + outlineBtnColor + ';' +
                      /* Rest-state drop shadow so outline buttons read as tappable
                         on light or busy pages. Uses a neutral black alpha (not the
                         outline color): a color-keyed shadow is invisible against a
                         like-colored surface, whereas a neutral shadow lifts the
                         button off any background. Kept lighter than the filled
                         style (0 2px 8px primary) so outline stays visually distinct.
                         Applied to the shared .beexy-consent-btn class, so
                         accept/customize/deny stay equal-weight by construction. */
                      'box-shadow: 0 2px 6px rgba(0,0,0,0.14);' +
                  '}' +
                  '.beexy-consent-btn:hover {' +
                      'background: ' + tintCss(readable.outlineButtons, oRgba(0.15)) + ';' +
                      'box-shadow: 0 4px 10px rgba(0,0,0,0.20);' +
                  '}'
                : cfg.buttonStyle === 'filled-outline'
                /* Filled-outline: solid primary bg + visible btn-text border */
                ? '.beexy-consent-btn {' +
                      'background: var(--beexy-consent-primary);' +
                      'color: var(--beexy-consent-btn-text);' +
                      'border-color: var(--beexy-consent-btn-text);' +
                      'box-shadow: 0 2px 8px ' + pRgba(0.25) + ';' +
                  '}' +
                  '.beexy-consent-btn:hover {' +
                      'background: var(--beexy-consent-primary-dark);' +
                      'border-color: var(--beexy-consent-btn-text);' +
                      'box-shadow: 0 4px 12px ' + pRgba(0.35) + ';' +
                  '}'
                /* Filled (default): solid primary bg, auto-contrast text */
                : '.beexy-consent-btn {' +
                      'background: var(--beexy-consent-primary);' +
                      'color: var(--beexy-consent-btn-text);' +
                      'border-color: var(--beexy-consent-primary);' +
                      'box-shadow: 0 2px 8px ' + pRgba(0.25) + ';' +
                  '}' +
                  '.beexy-consent-btn:hover {' +
                      'background: var(--beexy-consent-primary-dark);' +
                      'border-color: var(--beexy-consent-primary-dark);' +
                      'box-shadow: 0 4px 12px ' + pRgba(0.35) + ';' +
                  '}'
            ) +

            /* CI-2d (host !important defense; evidence: test/test-hostile-css.html
               #important). Re-pin the ACTIVE button style's visual identity
               (bg / text / border / casing) with !important so a host rule like
               `button { background: ... !important }` cannot repaint our buttons.
               Values mirror the variant block above -- keep in sync. Padding is
               deliberately NOT pinned so the density @media overrides keep
               working. The secondary-button block below re-overrides bg/color/
               border for deny-in-opt-out (it sits later, so it still wins). */
            (function () {
                var bg, fg, bd, bgH, bdH;
                if (cfg.buttonStyle === 'outline') {
                    bg = 'transparent'; fg = outlineBtnColor; bd = outlineBtnColor;
                    bgH = tintCss(readable.outlineButtons, oRgba(0.15)); bdH = outlineBtnColor;
                } else if (cfg.buttonStyle === 'filled-outline') {
                    bg = 'var(--beexy-consent-primary)'; fg = 'var(--beexy-consent-btn-text)'; bd = 'var(--beexy-consent-btn-text)';
                    bgH = 'var(--beexy-consent-primary-dark)'; bdH = 'var(--beexy-consent-btn-text)';
                } else {
                    bg = 'var(--beexy-consent-primary)'; fg = 'var(--beexy-consent-btn-text)'; bd = 'var(--beexy-consent-primary)';
                    bgH = 'var(--beexy-consent-primary-dark)'; bdH = 'var(--beexy-consent-primary-dark)';
                }
                return '.beexy-consent-btn {' +
                        'background: ' + bg + ' !important;' +
                        'color: ' + fg + ' !important;' +
                        'border-color: ' + bd + ' !important;' +
                        'border-style: solid !important;' +
                        'border-width: var(--beexy-consent-border-width) !important;' +
                        'text-transform: ' + (cfg.buttonTextUppercase ? 'uppercase' : 'none') + ' !important;' +
                    '}' +
                    '.beexy-consent-btn:hover {' +
                        'background: ' + bgH + ' !important;' +
                        'border-color: ' + bdH + ' !important;' +
                    '}';
            })() +

            /* Secondary button: outline style for non-primary actions in opt-out regions.
               Filled style: use primary color (ghost of the filled button).
               Outline/filled-outline: use btn-outline color (consistent with overall style). */
            (btnConfig !== 'full'
                ? (function () {
                      var secColor = solidCss(readable.secondary, cfg.buttonStyle === 'filled' ? 'var(--beexy-consent-primary)' : 'var(--beexy-consent-btn-outline)', 'var(--beexy-consent-text)');
                      var secHover = tintCss(readable.secondary, cfg.buttonStyle === 'filled' ? pRgba(0.1) : oRgba(0.1));
                      /* Same neutral drop shadow given to outline buttons, so the
                         deny-in-opt-out-region action reads as tappable and stays
                         equal-weight with the primary action. Neutral (not color-keyed)
                         for the same reason: it must show against any background. */
                      return '.beexy-consent-btn-secondary {' +
                          'background: transparent !important;' +
                          'color: ' + secColor + ' !important;' +
                          'border-color: ' + secColor + ' !important;' +
                          'box-shadow: 0 2px 6px rgba(0,0,0,0.14) !important;' +
                      '}' +
                      '.beexy-consent-btn-secondary:hover {' +
                          'background: ' + secHover + ' !important;' +
                          'box-shadow: 0 4px 10px rgba(0,0,0,0.20) !important;' +
                      '}';
                  })()
                : '') +

            /* The opt-in Customize button in the outline look (1.18.0): its own rule, naming
               only Customize, in the Primary color with every button style; the opt-out rule
               above stays as it was. Built per:
               docs/superpowers/plans/2026-12-18-allow-all-position-review.md */
            (btnConfig === 'full' && cfg.customizeButtonStyle === 'outline'
                ? '.beexy-consent-customize-btn.beexy-consent-btn-secondary {' +
                      'background: transparent !important;' +
                      'color: ' + customizeColor + ' !important;' +
                      'border-color: ' + customizeColor + ' !important;' +
                      'box-shadow: 0 2px 6px rgba(0,0,0,0.14) !important;' +
                  '}' +
                  '.beexy-consent-customize-btn.beexy-consent-btn-secondary:hover {' +
                      'background: ' + tintCss(readable.customize, pRgba(0.1)) + ' !important;' +
                      'box-shadow: 0 4px 10px rgba(0,0,0,0.20) !important;' +
                  '}'
                : '') +

            /* BACKLOG #66: round the bottom corners to the shell radius so the
               opaque panel follows the banner's rounded shape (the shell clips
               with overflow-clip-margin: 8px, which squares its clip, so a
               square-cornered child would otherwise overflow the rounded border
               at the bottom corners). Top corners stay square: they sit under the
               tab strip, mid-shell. Bottom radius tracks the same variable the
               shell uses, so it matches at every cornerStyle. The background
               !important pin (host-CSS hardening, #64) is deliberately preserved. */
            '.beexy-consent-panel { display: none; background: var(--beexy-consent-bg) !important; border-bottom-left-radius: var(--beexy-consent-radius); border-bottom-right-radius: var(--beexy-consent-radius); }' +
            '.beexy-consent-panel.beexy-consent-active {' +
                'display: flex;' +
                'flex-direction: column;' +
                'flex: 1;' +
                'min-height: 0;' +
                'overflow: hidden;' +
            '}' +

            /* Re-open consent widget */
            '#' + cfg.widgetId + ' {' +
                'position: fixed;' +
                'bottom: 12px; ' + cfg.widgetPosition + ': 12px;' +
                'width: 40px; height: 40px;' +
                'background: var(--beexy-consent-widget-bg) !important;' +
                'border: 1px solid var(--beexy-consent-widget-content);' +
                'border-radius: 50%;' +
                'cursor: pointer;' +
                'z-index: 2147483645;' +
                'display: none;' +
                'align-items: center;' +
                'justify-content: center;' +
                'overflow: visible;' +
                'transform: translateZ(0);' +
                'transition: transform 0.2s ease;' +
            '}' +
            '#' + cfg.widgetId + ':hover {' +
                'transform: scale(1.08) translateZ(0);' +
            '}' +
            '#' + cfg.widgetId + ' svg {' +
                'width: 60%; height: 60%;' +
                'display: block;' +
                'fill: var(--beexy-consent-widget-content);' +
            '}' +
            /* Custom white-label widget logo: recoloured to Widget content color
               via CSS mask (an <img> cannot be tinted; the SVG has no fill attr).
               Mirrors .beexy-consent-badge-mono. */
            '#' + cfg.widgetId + ' .beexy-consent-widget-logo-mono {' +
                'display: block;' +
                'width: 70%; height: 70%;' +
                'background-color: var(--beexy-consent-widget-content);' +
                '-webkit-mask-size: contain;' +
                'mask-size: contain;' +
                '-webkit-mask-repeat: no-repeat;' +
                'mask-repeat: no-repeat;' +
                '-webkit-mask-position: center;' +
                'mask-position: center;' +
            '}' +

            '@media (max-width: 600px) {' +
                '.beexy-consent {' +
                    'top: auto;' +
                    'left: 50%;' +
                    'bottom: 6px;' +
                    'transform: translateX(-50%);' +
                    'width: calc(100vw - 16px);' +
                    'max-width: calc(100vw - 16px);' +
                    'max-height: calc(100dvh - 12px);' +
                    'border-radius: 12px;' +
                    'animation: beexyConsentPopMobile 0.5s cubic-bezier(0.16, 1, 0.3, 1);' +
                '}' +
                /* BACKLOG #66: match the panel bottom corners to the shell's
                   hardcoded 12px mobile radius (the shell forces 12px on mobile
                   regardless of cornerStyle, so the panel cannot use the desktop
                   radius variable here). */
                '.beexy-consent-panel { border-bottom-left-radius: 12px; border-bottom-right-radius: 12px; }' +
                '.beexy-consent-content { max-height: none; }' +
                '.beexy-consent-header, .beexy-consent-content, .beexy-consent-actions, .beexy-consent-dnsmpi {' +
                    'padding-left: var(--beexy-consent-md-pad-x);' +
                    'padding-right: var(--beexy-consent-md-pad-x);' +
                '}' +
                '.beexy-consent-header { padding-top: var(--beexy-consent-md-pad-y); }' +
                '.beexy-consent-content { padding-top: var(--beexy-consent-md-pad-y); padding-bottom: var(--beexy-consent-md-pad-y); }' +
                '.beexy-consent-tabs {' +
                    'margin-left: var(--beexy-consent-md-tab-margin-x);' +
                    'margin-right: var(--beexy-consent-md-tab-margin-x);' +
                    'margin-top: var(--beexy-consent-md-tab-margin-y);' +
                '}' +
                '.beexy-consent-actions {' +
                    'flex-direction: column;' +
                    'gap: var(--beexy-consent-md-action-gap);' +
                    'padding-bottom: var(--beexy-consent-md-pad-b-actions);' +
                '}' +
                '.beexy-consent-btn { padding: var(--beexy-consent-md-btn-pad-y) var(--beexy-consent-md-btn-pad-x); font-size: var(--beexy-consent-md-btn-size); }' +
                '.beexy-consent-tab { font-size: var(--beexy-consent-md-tab-btn-size); padding: var(--beexy-consent-md-tab-btn-pad-y) var(--beexy-consent-md-tab-btn-pad-x); }' +
                '.beexy-consent-title { font-size: var(--beexy-consent-md-title-size); margin-bottom: var(--beexy-consent-md-title-mb); }' +
                '.beexy-consent-text { font-size: var(--beexy-consent-md-body-size); line-height: var(--beexy-consent-md-body-lh); }' +
                '.beexy-consent-logo-img { height: var(--beexy-consent-md-logo-h); }' +
                '.beexy-consent-badge-logo { height: var(--beexy-consent-md-badge-h); }' +
                '.beexy-consent-badge-mono { width: 48px; }' +
                '.beexy-consent-badge-text { font-size: 8px; }' +
                '#' + cfg.widgetId + ' { bottom: 12px; ' + cfg.widgetPosition + ': 12px; width: 36px; height: 36px; }' +
            '}' +

            '@media (max-height: 500px) {' +
                '.beexy-consent-content { max-height: none; padding-top: 16px; padding-bottom: 16px; }' +
                '.beexy-consent-actions { gap: 6px; padding-top: 8px; padding-bottom: 12px; }' +
                '.beexy-consent-btn { padding: 8px 16px; font-size: 13px; }' +
                '.beexy-consent-title { font-size: 16px; margin-bottom: 8px; }' +
                '.beexy-consent-logo-img { height: 22px; }' +
                '.beexy-consent-badge-logo { height: 14px; }' +
                '.beexy-consent-badge-mono { width: 42px; }' +
                '.beexy-consent-badge-text { font-size: 7px; }' +
                '.beexy-consent-header { padding-top: 10px; padding-bottom: 6px; }' +
                '.beexy-consent-tabs { margin-top: 6px; margin-bottom: 4px; }' +
                '.beexy-consent-tab { padding: 5px 8px; font-size: 12px; }' +
            '}' +

            '@media (prefers-reduced-motion: reduce) {' +
                '.beexy-consent { animation: none; }' +
                '.beexy-consent-toggle, .beexy-consent-toggle::after, .beexy-consent-expand-icon, .beexy-consent-tab, .beexy-consent-btn, .beexy-consent-category, .beexy-consent-category-header, .beexy-consent-close-btn, #' + cfg.widgetId + ' {' +
                    'transition: none;' +
                '}' +
            '}' +

            '.beexy-consent-dnsmpi {' +
                'text-align: center;' +
                'padding: 8px 28px 4px;' +
                'flex-shrink: 0;' +
            '}' +
            '.beexy-consent-dnsmpi-btn {' +
                'background: none;' +
                'border: none;' +
                'padding: 0;' +
                'font-size: 11px;' +
                'text-decoration: underline;' +
                dimOpacityCss(readable.doNotSell, 0.55) +
                'cursor: pointer;' +
                'font-family: var(--beexy-consent-font);' +
                'line-height: 1.4;' +
                (cfg.buttonTextUppercase ? 'text-transform: uppercase !important;' : '') +
            '}' +
            '.beexy-consent-dnsmpi-btn:hover { opacity: 1; }' +

            /* Base reset: suppress all browser-default focus rings inside banner.
               Banner shell itself is included (it carries tabindex="-1" so it
               can receive programmatic focus on open; without this reset the
               browser would paint its default outline). */
            '#' + cfg.bannerId + ',' +
            '#' + cfg.bannerId + ':focus,' +
            '#' + cfg.bannerId + ' button,' +
            '#' + cfg.bannerId + ' a,' +
            '#' + cfg.bannerId + ' [tabindex="0"],' +
            '#' + cfg.widgetId + ',' +
            '#' + cfg.bannerId + ' button:focus,' +
            '#' + cfg.bannerId + ' a:focus,' +
            '#' + cfg.bannerId + ' [tabindex="0"]:focus,' +
            '#' + cfg.widgetId + ':focus {' +
                'outline: none;' +
            '}' +

            /* WCAG 2.4.7: Visible focus ring for keyboard navigation only.
               Outline projects 5px outside the element (3px outline + 2px
               offset). The banner's overflow-clip-margin lets these rings
               escape the banner's clip box. position:relative + z-index pulls
               the focused element above its adjacent siblings so they don't
               paint over the outermost ~1px of the ring (visible at tight
               flex gaps between sibling tabs/buttons). Already-positioned
               elements (widget is position:fixed) ignore the relative. */
            '#' + cfg.bannerId + ' button:focus-visible,' +
            '#' + cfg.bannerId + ' .beexy-consent-badge:focus-visible,' +
            '#' + cfg.bannerId + ' .beexy-consent-toggle:focus-visible {' +
                'outline: 3px solid ' + ringColor + ';' +
                'outline-offset: 2px;' +
                'position: relative;' +
                'z-index: 1;' +
            '}' +
            /* The floating widget sits on the site's page, which the banner cannot
               measure, so its ring keeps the Primary color (1.19.0). */
            '#' + cfg.widgetId + ':focus-visible {' +
                'outline: 3px solid ' + cfg.primaryColor + ';' +
                'outline-offset: 2px;' +
                'position: relative;' +
                'z-index: 1;' +
            '}' +

            /* Shell-level focus ring (BACKLOG #20, v1.4.0). Painted on the
               banner shell whenever .beexy-consent-shell-focused is present. Driven by
               JS, not by :focus-visible | persists through mouse clicks on
               inner controls, only removed when the user first presses a
               navigation key (Tab / Shift+Tab / arrow). At that point JS
               removes the class and transfers focus to the Consent tab so the
               inner :focus-visible ring takes over. Offset is 0 so the ring
               sits flush against the banner's 1px border, reading as a
               continuous outer edge rather than a floating halo. Every visitor
               sees it on each open. It keeps the Primary color (1.19.1, backlog
               117, as up to 1.18.0) and is not measured: it sits on the banner
               box, not on a control, and goes away at the first navigation key,
               when the controls' own rings take over in the 1.19.0 ring color.
               Built per: docs/superpowers/plans/2026-12-22-banner-frame-build.md */
            '#' + cfg.bannerId + '.beexy-consent-shell-focused {' +
                'outline: 3px solid ' + cfg.primaryColor + ';' +
                'outline-offset: 0;' +
            '}' +

            /* Visually-hidden helper for aria-live region (WCAG 4.1.3) */
            '.beexy-consent-sr-only {' +
                'position: absolute;' +
                'width: 1px; height: 1px;' +
                'padding: 0; overflow: hidden;' +
                'clip: rect(0,0,0,0);' +
                'white-space: nowrap; border: 0;' +
            '}' +
            '';

        /* Host-CSS isolation (CI-2): id-scope every dialog rule under the
           banner id so host selectors without an id cannot outrank us. The
           reset + per-element !important pins (below, in the css string) handle
           inheritance and host !important. See scopeBannerCss + plan CI-2. */
        var html = '<style>' +
            scopeBannerCss(css, cfg.bannerId, [cfg.widgetId, cfg.overlayId, cfg.containerId]) +
            '</style>';

        /* Build dynamic category HTML for Details panel */
        var categoriesHTML = '';
        var categories = globalConfig.categories || [];
        for (var i = 0; i < categories.length; i++) {
            var cat = categories[i];
            var catName = getText('categories.' + cat.key + '.name');
            var catDesc = getText('categories.' + cat.key + '.description');
            var isOn = cat.alwaysOn || defaults[cat.key];
            var toggleClass = isOn ? ' beexy-consent-active' : '';
            var disabledClass = cat.alwaysOn ? ' beexy-consent-disabled' : '';
            var ariaLabel = cat.alwaysOn
                ? getText('aria.toggleLabelAlwaysOn').replace('{name}', catName)
                : getText('aria.toggleLabel').replace('{name}', catName);

            categoriesHTML +=
                '<div class="beexy-consent-category">' +
                    '<button class="beexy-consent-category-header">' +
                        '<div class="beexy-consent-category-info">' +
                            '<div class="beexy-consent-expand-icon"></div>' +
                            '<span class="beexy-consent-category-name">' + catName + '</span>' +
                        '</div>' +
                        '<div class="beexy-consent-category-controls">' +
                            '<div class="beexy-consent-toggle' + toggleClass + disabledClass + '" data-category="' + cat.key + '" role="switch" aria-checked="' + (isOn ? 'true' : 'false') + '" aria-label="' + ariaLabel + '" tabindex="0"></div>' +
                        '</div>' +
                    '</button>' +
                    '<div class="beexy-consent-category-content">' +
                        '<p>' + catDesc + '</p>' +
                        buildCookieTableHTML(getCookiesForCategory(cat.key)) +
                    '</div>' +
                '</div>';
        }

        /* Unknown cookies section (BACKLOG #21). Appended to the
           Details panel body after the 4 category sections.
           Returns empty string when residual is zero, so the
           section is omitted entirely with no empty-state stub. */
        categoriesHTML += buildUnknownCookiesHTML(unknownCookies);

        /* Close button aria-label */
        var closeAriaLabel = getText('closeButton.ariaLabel');

        /* WCAG 4.1.3: Screen reader announcement region, visually hidden, updated on showBanner() */
        html += '<div id="beexyConsentLiveRegion" aria-live="polite" aria-atomic="true" class="beexy-consent-sr-only"></div>';

        /* Re-open consent widget (floating Voxxy logo) */
        var widgetIcon = cfg.widgetLogoUrl
            ? '<span class="beexy-consent-widget-logo-mono" aria-hidden="true" style="pointer-events:none;-webkit-mask-image:url(' + cfg.widgetLogoUrl + ');mask-image:url(' + cfg.widgetLogoUrl + ');"></span>'
            : '<svg style="pointer-events:none" width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><path d="M10.9,8.8H9.2L8.5,10H7.1l-1.1,1.9l0.3,0.6l-0.9,1.6l0.7,1.1l-0.7,1.1l1,1.6l-0.4,0.6l1.1,1.8h1.4l0.7,1.2h1.7l0.8-1.4v-9.7L10.9,8.8z M9.4,9.3h1.2l0.6,1.1v1.7l-2.3-1.9l0,0L9.4,9.3z M11.2,17.5l-3.7,0.1l3.7-2.1V17.5z M11.2,14.8l-3.7-2.1l3.7,0.1V14.8z M7.4,10.5h1.1l2.3,1.8l-4-0.1l0,0l-0.2-0.3L7.4,10.5z M6.1,14.1l0.7-1.2l0,0l3.8,2.1h-4L6.1,14.1z M6.1,16.3l0.5-0.9h4l-3.8,2.1L6.1,16.3z M6.6,18.4L6.8,18l0,0l4-0.1l-2.3,1.8H7.4L6.6,18.4z M10.6,21H9.4l-0.5-0.9l0,0l2.3-1.9v1.7L10.6,21z"/><path d="M19.1,9.5c-1.1-1.5-2.7-2.6-4.5-3.2V1.7h0.9V0H8.4v1.7h0.9v4.7C7.5,6.9,6,8,4.9,9.5C3.7,11.1,3.1,13,3.1,15c0,5,4.1,9,9,9s9-4.1,9-9C21,13,20.3,11.1,19.1,9.5 M12,23.5c-4.7,0-8.5-3.9-8.5-8.5c0-3.8,2.5-7.1,6.1-8.1h0.2V1.3H8.9V0.5h6.2v0.8h-0.9v5.5h0.2c3.6,1.1,6,4.5,6,8.1C20.5,19.6,16.7,23.5,12,23.5"/><rect x="8.8" y="1.3" width="6.3" height="0.4"/><path d="M17.8,15.2l0.7-1.1l-0.9-1.6l0.3-0.6l-1.1-1.8h-1.4l-0.7-1.2H13l-0.8,1.4V20l0.8,1.4h1.7l0.7-1.2h1.4l1.1-1.8l-0.3-0.6l0.9-1.6L17.8,15.2z M13.6,9.3h0.9v0.9h-0.9V9.3z M13.2,12.1h0.7v0.7h-0.7V12.1z M14.7,15h-1.4v-1.4h1.4V15z M15.3,11.7h-0.9v-0.8h0.9V11.7z M16.1,10.5h0.7v0.7h-0.7V10.5z M16.4,13.4h-0.9v-0.9h0.9V13.4z M17.4,14.2h-0.6v-0.6h0.6V14.2z"/><rect x="15.7" y="8.4" width="1.2" height="1.2"/><rect x="16.7" y="5.9" width="0.9" height="0.9"/><rect x="14.3" y="7.5" width="0.9" height="0.9"/></svg>';
        html += '<div id="' + cfg.widgetId + '" role="button" tabindex="0" aria-label="' + getText('widget.ariaLabel') + '">' +
            widgetIcon +
        '</div>';

        /* Badge: tier-aware logo selection */
        var showBadge, badgeLogoUrl, badgeMono;
        if (cfg.agencyLogoUrl) {
            /* Agency with custom logo, render in text color via mask */
            showBadge = true;
            badgeLogoUrl = cfg.agencyLogoUrl;
            badgeMono = true;
        } else if (isAgency) {
            /* Agency without custom logo, hide badge entirely */
            showBadge = false;
        } else if (cfg.badgeLogoUrl) {
            /* Free, colored Voxxy logo (set by template), show as-is */
            showBadge = true;
            badgeLogoUrl = cfg.badgeLogoUrl;
            badgeMono = false;
        } else {
            /* Pro, monochrome Voxxy badge, render in text color via mask */
            showBadge = true;
            badgeLogoUrl = VOXXY_BADGE_LOGO;
            badgeMono = true;
        }

        /* Overlay */
        html += '<div id="' + cfg.overlayId + '"></div>';

        /* Banner */
        html += '<div id="' + cfg.bannerId + '" class="beexy-consent" role="dialog" aria-modal="true" aria-labelledby="beexyConsentTitle" tabindex="-1" style="display:none;">' +

            /* Header */
            '<div class="beexy-consent-header">' +
                (cfg.logoUrl ? '<img class="beexy-consent-logo-img" src="' + cfg.logoUrl + '" alt="Logo" />' : '') +
                '<div class="beexy-consent-header-right">' +
                    (showBadge
                        ? '<a class="beexy-consent-badge" href="' + (cfg.agencyUrl || VOXXY_URL) + '" target="_blank" rel="noopener noreferrer" aria-label="Privacy by ' + (cfg.agencyUrl ? cfg.agencyUrl.replace(/^https?:\/\//, '') : 'Voxxy Creative Lab') + '">' +
                              '<span class="beexy-consent-badge-text">Privacy by</span>' +
                              (badgeMono
                                  ? '<span class="beexy-consent-badge-logo beexy-consent-badge-mono" aria-hidden="true" style="-webkit-mask-image:url(' + badgeLogoUrl + ');mask-image:url(' + badgeLogoUrl + ');"></span>'
                                  : '<img class="beexy-consent-badge-logo" src="' + badgeLogoUrl + '" alt="" />') +
                          '</a>'
                        : '') +
                    (model.showCloseButton ? '<button class="beexy-consent-close-btn" id="beexyConsentCloseBtn" aria-label="' + closeAriaLabel + '" title="' + closeAriaLabel + '"></button>' : '') +
                '</div>' +
            '</div>' +

            /* Tabs */
            '<div class="beexy-consent-tabs" role="tablist">' +
                '<button class="beexy-consent-tab beexy-consent-active" role="tab" data-tab="consent" aria-selected="true" aria-controls="consentPanel">' + getText('tabs.consent') + '</button>' +
                '<button class="beexy-consent-tab" role="tab" data-tab="details" aria-selected="false" aria-controls="detailsPanel">' + getText('tabs.details') + '</button>' +
                '<button class="beexy-consent-tab" role="tab" data-tab="about" aria-selected="false" aria-controls="aboutPanel">' + getText('tabs.about') + '</button>' +
            '</div>' +

            /* ── Consent Panel ── */
            '<div id="consentPanel" class="beexy-consent-panel beexy-consent-active" role="tabpanel">' +
                '<div class="beexy-consent-content">' +
                    '<h5 class="beexy-consent-title" id="beexyConsentTitle">' + getText('banner.title') + '</h5>' +
                    '<p class="beexy-consent-text">' +
                        getText('banner.description') +
                        privacyLink +
                    '</p>' +
                '</div>' +
                '<div class="beexy-consent-actions">' +
                    consentButtons +
                '</div>' +
                getDnsmpiLinkHtml() +
            '</div>' +

            /* ── Details Panel (dynamic categories) ── */
            '<div id="detailsPanel" class="beexy-consent-panel" role="tabpanel">' +
                '<div class="beexy-consent-content">' +
                    categoriesHTML +
                '</div>' +
                '<div class="beexy-consent-actions">' +
                    (getModelName() === 'opt-in'
                        ? '<button class="beexy-consent-btn beexy-consent-accept-btn">' + getText('buttons.allowAll') + '</button>' +
                          '<button id="beexyConsentAllowSelBtn" class="beexy-consent-btn" disabled>' + getText('buttons.allowSelection') + '</button>' +
                          '<button class="beexy-consent-btn beexy-consent-deny-btn">' + getText('buttons.denyAll') + '</button>'
                        : '<button class="beexy-consent-btn beexy-consent-accept-btn">' + getText('buttons.allowAll') + '</button>' +
                          '<button id="beexyConsentDenySelBtn" class="beexy-consent-btn beexy-consent-btn-secondary">' + getText('buttons.denyAll') + '</button>'
                    ) +
                '</div>' +
                getDnsmpiLinkHtml() +
            '</div>' +

            /* ── About Panel ── */
            '<div id="aboutPanel" class="beexy-consent-panel" role="tabpanel">' +
                '<div class="beexy-consent-content">' +
                    '<h5 class="beexy-consent-title">' + getText('about.title') + '</h5>' +
                    featuresLinkHtml +
                    '<p class="beexy-consent-text">' +
                        getText('about.description') +
                    '</p>' +
                    controllerText +
                    perimeterText +
                '</div>' +
                '<div class="beexy-consent-actions">' +
                    consentButtons +
                '</div>' +
                getDnsmpiLinkHtml() +
            '</div>' +

        '</div>';

        return html;
    }

    /* ═══════════════════════════════════════════════
       INITIALIZE BANNER & BIND EVENTS
       All events use addEventListener (CSP-safe)
       ═══════════════════════════════════════════════ */

    function initializeBanner() {
        var body = document.body;
        if (!body) { setTimeout(initializeBanner, 100); return; }
        if (document.getElementById(cfg.bannerId)) return;

        var ready = 0;
        var needed = 2; // config + region; may become 3 if lang file needed
        function onReady() {
            ready++;
            if (ready < needed) return;
            /* Config, region, and language (if needed) are all resolved, proceed */

            if (!validateConfig(globalConfig)) {
                console.warn('[Beexy Consent] Invalid config, using fallback');
                globalConfig = FALLBACK_CONFIG;
            }

            /* 1.16.0, before anything reads the consent record: the guard (a
               late server reply must not bring back an older choice), the
               one-time upgrade (exp and dom for older records), and, only on
               sites without Identity's loader, today's write on every page with
               the time left. At most one write per cookie.
               Built per: docs/superpowers/plans/2026-11-20-consent-1.16.0-build.md */
            var guardWrote = runConsentGuard();
            scheduleConsentGuardIfRecent();
            if (!guardWrote && !upgradeConsentRecord()) { refreshConsentCookies(); }

            /* Fire correct consent defaults based on region config.
               Standalone mode: single consent,default call (no pessimistic-then-update).
               GTM mode: defaults already set by template (all denied + wait_for_update).
               Banner only fires consent,update for non-strict regions (opt-out/gpc). */
            var defaults = getEffectiveDefaults();
            if (!window.beexyConsentGtmManaged) {
                var defaultState = buildConsentModeState(defaults);
                defaultState.wait_for_update = window.beexyConsentWaitForUpdate || (globalConfig.consentMode && globalConfig.consentMode.waitForUpdate) || 500;
                gtag('consent', 'default', defaultState);
            } else {
                var existingRaw = readCookie(cfg.cookieName);
                var existingParsed = null;
                if (existingRaw) {
                    try { existingParsed = JSON.parse(existingRaw); } catch (e) { existingParsed = null; }
                }
                /* Apply the region default whenever there is no EXPLICIT consent
                   yet. A provisional cookie (Pixel fallback / stale) is overruled
                   100%. needsUpdate is true only for granted (opt-out) defaults, so
                   opt-in writes nothing pre-consent. The none model (showBanner
                   false) is EXCLUDED here: its dedicated auto-grant block below owns
                   that path and must fire 'auto-grant', not read a provisional cookie
                   this block would otherwise have written first. #44. */
                if (!isExplicitConsent(existingParsed) && getMode().showBanner !== false) {
                    var needsUpdate = defaults.preferences || defaults.analytics || defaults.marketing;
                    if (needsUpdate) {
                        updateConsentMode(defaults);
                        /* 1.16.0: only when the record is new, differs or has run out. */
                        if (provisionalNeedsWrite(existingParsed, defaults, cfg.region, isGpcEnabled(), existingParsed ? isConsentExpired(existingParsed, getConsentExpiry(), 1) : true)) {
                            writeProvisionalConsent(defaults);
                        } else {
                            consentState.explicitConsent = false;
                            window.beexyConsent = consentState;
                        }
                    }
                }
            }
            consentState.permissions = defaults;

            /* ── "none" model: auto-grant silently, no UI ── */
            var mode = getMode();
            if (mode.showBanner === false) {
                var allGranted = { necessary: true, preferences: true, analytics: true, marketing: true };
                var existingNone = readCookie(cfg.cookieName);
                if (existingNone) {
                    try {
                        var parsedNone = JSON.parse(existingNone);
                        if (parsedNone.version === consentState.version) {
                            consentState = parsedNone;
                            window.beexyConsent = consentState;
                            sendConsentEvents('existing', parsedNone.permissions);
                            return;
                        }
                    } catch (e) { /* re-grant below */ }
                }
                consentState.permissions = allGranted;
                consentState.explicitConsent = false;
                window.beexyConsent = consentState;
                var autoGrantExpiry = getConsentExpiry();
                writeConsentRecord({
                    cid: getOrCreateConsentId(),
                    version: consentState.version,
                    permissions: allGranted,
                    explicitConsent: false,
                    timestamp: new Date().toISOString(),
                    region: cfg.region,
                    gpcApplied: false
                }, autoGrantExpiry);
                // Never store a failed lookup ("unknown") as the region (backlog 70).
                if (isKnownRegion(cfg.region)) {
                    setCookie(GEO_COOKIE_NAME, cfg.region, autoGrantExpiry);
                }
                syncReloadRef(allGranted);
                sendConsentEvents('auto-grant', allGranted);
                return;
            }

            /* Detect known services for cookie declaration tables */
            detectKnownServices();

            /* Compute unknown-cookies residual once (BACKLOG #21). Runs
               after detectKnownServices so the same scan timing covers
               both detection paths. See helper rationale at the
               UNKNOWN COOKIES block near buildUnknownCookiesHTML. */
            var knownPatterns = flattenKnownCookieNames(globalConfig);
            var actualCookies = parseActualCookies();
            unknownCookies = getUnknownCookies(actualCookies, knownPatterns, customCookies);

            /* Owner-facing diagnostic: when enableDebugLogging is on,
               tell the site owner exactly which GTM template fields
               they need to populate to classify these cookies. Skipped
               on zero residual or when debug is off, so production
               sites stay silent for normal visitors. BACKLOG #21. */
            if (window.beexyConsentEnableDebugLogging && unknownCookies.length > 0) {
                console.groupCollapsed('[Beexy Consent] ' + unknownCookies.length + ' unknown cookie(s) detected');
                console.log('These cookies are not classified in the auto-detection database.');
                console.log('Declare them in: GTM Template > Cookie Declarations > Additional cookies');
                console.log('Per row, fill 5 fields:');
                console.log('  Cookie name    (matches one of the names below)');
                console.log('  Category       (one of: necessary, preferences, analytics, marketing)');
                console.log('  Purpose        (free text)');
                console.log("  Duration       (free text, e.g. '1 year' or 'Session')");
                console.log("  Provider       (free text, e.g. 'Acme Inc')");
                console.table(unknownCookies.map(function (c) {
                    return { name: c.name, value: (c.value || '').slice(0, 60) };
                }));
                console.groupEnd();
            }

            var container = document.createElement('div');
            container.id = cfg.containerId;
            container.innerHTML = createBannerHTML();
            body.appendChild(container);

            /* Apply desktop AND mobile density preset tokens on the container.
               Custom properties cascade to all .beexy-consent-* descendants and
               override the spacious defaults declared at :root. Mobile tokens
               (--beexy-consent-md-*) are also written but only take effect inside
               @media (max-width: 600px). v1.5.0+. */
            applyDensity(container, bannerDensity, mobileBannerDensity);

            /* ── Close button ── */
            var closeBtn = document.getElementById('beexyConsentCloseBtn');
            if (closeBtn) {
                closeBtn.addEventListener('click', function () { handleConsent('accept-all'); });
            }

            /* ── Tab buttons ── */
            var tabBtns = container.querySelectorAll('.beexy-consent-tab');
            for (var t = 0; t < tabBtns.length; t++) {
                tabBtns[t].addEventListener('click', (function (btn) {
                    return function () {
                        switchTab(btn.getAttribute('data-tab'));
                        for (var a = 0; a < tabBtns.length; a++) {
                            tabBtns[a].setAttribute('aria-selected', tabBtns[a] === btn ? 'true' : 'false');
                        }
                    };
                })(tabBtns[t]));
            }

            /* ── Deny all buttons ── */
            var denyBtns = container.querySelectorAll('.beexy-consent-deny-btn');
            for (var d = 0; d < denyBtns.length; d++) {
                denyBtns[d].addEventListener('click', function () { handleConsent('deny-all'); });
            }

            /* ── Accept all buttons ── */
            var acceptBtns = container.querySelectorAll('.beexy-consent-accept-btn');
            for (var a = 0; a < acceptBtns.length; a++) {
                acceptBtns[a].addEventListener('click', function () { handleConsent('accept-all'); });
            }

            /* ── Customize buttons ── */
            var customBtns = container.querySelectorAll('.beexy-consent-customize-btn');
            for (var c = 0; c < customBtns.length; c++) {
                customBtns[c].addEventListener('click', function () { switchTab('details'); });
            }

            /* ── Category headers (expand/collapse) ──
               For headers WITH a toggle: left-of-name click expands;
               right-of-name click flips the toggle. For headers WITHOUT a
               toggle (unknown-cookies dropdown, BACKLOG #21), any click
               anywhere on the header expands/collapses. */
            var headers = container.querySelectorAll('.beexy-consent-category-header');
            for (var h = 0; h < headers.length; h++) {
                headers[h].addEventListener('click', function (e) {
                    if (e.target.classList.contains('beexy-consent-toggle')) return;
                    var toggle = this.querySelector('.beexy-consent-toggle');
                    if (!toggle) {
                        toggleCategory(this);
                        return;
                    }
                    var nameSpan = this.querySelector('.beexy-consent-category-name');
                    var nameRect = nameSpan.getBoundingClientRect();
                    if (e.clientX <= nameRect.right) {
                        toggleCategory(this);
                    } else if (!toggle.classList.contains('beexy-consent-disabled')) {
                        toggleSwitch(toggle);
                    }
                });
            }

            /* ── Toggle switches ── */
            var toggles = container.querySelectorAll('.beexy-consent-toggle');
            for (var g = 0; g < toggles.length; g++) {
                toggles[g].addEventListener('click', function (e) {
                    toggleSwitch(this, e);
                });
                toggles[g].addEventListener('keydown', function (e) {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleSwitch(this, e);
                    }
                });
            }

            /* ── Details panel dynamic buttons ── */
            var allowSelBtn = document.getElementById('beexyConsentAllowSelBtn');
            if (allowSelBtn) {
                allowSelBtn.addEventListener('click', function () { handleConsent('selected'); });
            }
            var denySelBtn = document.getElementById('beexyConsentDenySelBtn');
            if (denySelBtn) {
                denySelBtn._consentType = 'deny-all';
                denySelBtn.addEventListener('click', function () {
                    handleConsent(this._consentType || 'deny-all');
                });
            }

            /* ── DNSMPI buttons ── */
            var dnsmptBtns = container.querySelectorAll('.beexy-consent-dnsmpi-btn');
            for (var ns = 0; ns < dnsmptBtns.length; ns++) {
                dnsmptBtns[ns].addEventListener('click', function () { handleConsent('dnsmpi'); });
            }

            /* ── Re-open widget ── */
            var widget = document.getElementById(cfg.widgetId);
            if (widget) {
                widget.addEventListener('click', function () {
                    showBanner();
                    switchTab('consent');
                });
                widget.addEventListener('keydown', function (e) {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        showBanner();
                        switchTab('consent');
                    }
                });
            }

            /* ── Keyboard accessibility (WCAG 2.1.1, 2.1.2, 2.4.3) ── */
            document.addEventListener('keydown', function (e) {
                var banner = document.getElementById(cfg.bannerId);
                if (!banner || banner.style.display === 'none') return;

                /* BACKLOG #20: first keyboard interaction transfers focus from
                   the banner shell to the first focusable inner control.
                   Triggered by Tab / Shift+Tab / arrows / Enter / Space. The
                   shell-focused class is removed so the inner :focus-visible
                   ring takes over. Escape is intentionally excluded (it closes
                   the banner via the existing handler, no transfer needed). */
                if (banner.classList.contains('beexy-consent-shell-focused')) {
                    var isNavKey = e.key === 'Tab' || e.key === 'ArrowLeft' ||
                                   e.key === 'ArrowRight' || e.key === 'ArrowUp' ||
                                   e.key === 'ArrowDown' || e.key === 'Enter' ||
                                   e.key === ' ';
                    if (isNavKey) {
                        banner.classList.remove('beexy-consent-shell-focused');
                        var consentTab = banner.querySelector('.beexy-consent-tab[data-tab="consent"]');
                        if (consentTab) {
                            e.preventDefault();
                            consentTab.focus({ focusVisible: true });
                            return;
                        }
                    }
                }

                /* Arrow keys: navigate between tabs (ARIA tablist pattern) */
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    var focused = document.activeElement;
                    if (focused && focused.getAttribute('role') === 'tab') {
                        var tabBtnsAK = container.querySelectorAll('.beexy-consent-tab');
                        var currentIdx = -1;
                        for (var ti = 0; ti < tabBtnsAK.length; ti++) {
                            if (tabBtnsAK[ti] === focused) { currentIdx = ti; break; }
                        }
                        if (currentIdx !== -1) {
                            var nextIdx = e.key === 'ArrowRight'
                                ? (currentIdx + 1) % tabBtnsAK.length
                                : (currentIdx - 1 + tabBtnsAK.length) % tabBtnsAK.length;
                            e.preventDefault();
                            tabBtnsAK[nextIdx].focus({ focusVisible: true });
                            tabBtnsAK[nextIdx].click();
                        }
                    }
                    return;
                }

                /* Escape: close banner (only when model permits closing without a choice) */
                if (e.key === 'Escape') {
                    if (getMode().showCloseButton) {
                        e.preventDefault();
                        handleConsent('accept-all');
                    }
                    return;
                }

                /* Tab / Shift+Tab: focus trap, cycle only within banner */
                if (e.key !== 'Tab') return;
                var focusable = banner.querySelectorAll('button:not([disabled]), [tabindex="0"]');
                if (!focusable.length) return;
                var first = focusable[0];
                var last = focusable[focusable.length - 1];
                if (e.shiftKey) {
                    if (document.activeElement === first) {
                        e.preventDefault();
                        last.focus({ focusVisible: true });
                    }
                } else {
                    if (document.activeElement === last) {
                        e.preventDefault();
                        first.focus({ focusVisible: true });
                    }
                }
            });

            /* Initialize toggle button text based on default states */
            updateDetailsBtns();

            /* Check for existing consent or show banner */
            checkExistingConsent();

            /* HD-0003-14: wire the outbound-link decorator once. Inert unless the
               feature is on and a perimeter is configured; it checks the live
               consent state at click time, so it also covers consent granted
               after load. */
            installHandoffDecorator();
        } /* end onReady */

        /* Config loads first, then triggers language + cookie-DB loading as siblings.
           Both are parallel-callbacks via the needed-counter ready gate (NOT Promise.all
           per plan v2 R3, preserves existing battle-tested orchestration).
           R2 guard: skip tier fetch when inline-config (window.beexyConsentConfig) has already
           populated knownCookies, those clients hand-rolled their config and we don't
           want to overwrite it from CDN. */
        function onConfigLoaded() {
            resolvedLang = resolveLanguage();
            if (resolvedLang !== 'en') {
                needed++; // extra ready signal for language file
                loadLanguage(resolvedLang, onReady);
            }
            if (!globalConfig.knownCookies || globalConfig.knownCookies.length === 0) {
                needed++; // extra ready signal for cookie database tier file
                loadCookieDatabase(cookieDatabaseTier, onReady);
            }
            onReady(); // signal config done
        }

        loadConfig(onConfigLoaded);
        resolveRegion(onReady);
    }

    /* ═══════════════════════════════════════════════
       PUBLIC API
       ═══════════════════════════════════════════════ */

    window.beexyConsentAPI = {
        showBanner: function () {
            showBanner();
            switchTab('consent');
        },
        getConsent: function () {
            return window.beexyConsent ? window.beexyConsent.permissions : null;
        },
        getRegion: function () {
            return cfg.region;
        },
        getLanguage: function () {
            return resolvedLang;
        },
        getMode: function () {
            return getModelName();
        },
        isGpcEnabled: isGpcEnabled,
        updateConsent: function (permissions) {
            if (permissions && typeof permissions === 'object') {
                permissions.necessary = true;
                consentState.permissions = Object.assign({}, consentState.permissions, permissions);
                window.beexyConsent = consentState;
                var apiExpiry = getConsentExpiry();
                writeConsentRecord({
                    cid: getOrCreateConsentId(),
                    version: consentState.version,
                    permissions: consentState.permissions,
                    explicitConsent: true,
                    timestamp: new Date().toISOString(),
                    region: cfg.region,
                    gpcApplied: isGpcEnabled()
                }, apiExpiry);
                // Never store a failed lookup ("unknown") as the region (backlog 70).
                if (isKnownRegion(cfg.region)) {
                    setCookie(GEO_COOKIE_NAME, cfg.region, apiExpiry);
                }
                syncReloadRef(consentState.permissions);
                sendConsentEvents('api_update', consentState.permissions);
                logConsent('api_update', consentState.permissions);
            }
        },
        resetConsent: function () {
            setCookie(cfg.cookieName, '', -1);
            rememberConsentWrite('', '', true, new Date().getTime());
            showBanner();
            switchTab('consent');
            hideWidget();
        }
    };

    /* ═══════════════════════════════════════════════
       INIT
       ═══════════════════════════════════════════════ */

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initializeBanner);
    } else {
        initializeBanner();
    }

})();
