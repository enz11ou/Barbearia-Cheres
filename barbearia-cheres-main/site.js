// Visual da página pública: abertura com a logo, entradas na rolagem, números contando, topo, hero e faixas.
// Não depende do Firebase e não mexe em agendamento/conta (isso é do app.js). Só anima transform e opacity.
(function () {
    'use strict';
    var html = document.documentElement;
    var reduced = false;
    try { reduced = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    var hasIO = 'IntersectionObserver' in window;

    // ============ TEXTO PALAVRA POR PALAVRA ============
    // Envolve cada palavra em <span class="w"><span class="wi">; palavras dentro de .shine levam o brilho junto.
    function splitWords(el) {
        if (!el || el.dataset.splitDone) return;
        el.dataset.splitDone = '1';
        var i = 0;
        function walk(node, extraClass) {
            Array.prototype.slice.call(node.childNodes).forEach(function (child) {
                if (child.nodeType === 3) {
                    var parts = child.textContent.split(/(\s+)/);
                    var frag = document.createDocumentFragment();
                    parts.forEach(function (part) {
                        if (!part) return;
                        if (/^\s+$/.test(part)) { frag.appendChild(document.createTextNode(' ')); return; }
                        var w = document.createElement('span'); w.className = 'w';
                        var wi = document.createElement('span'); wi.className = 'wi' + (extraClass ? ' ' + extraClass : '');
                        wi.style.setProperty('--i', i++); wi.textContent = part;
                        w.appendChild(wi); frag.appendChild(w);
                    });
                    node.replaceChild(frag, child);
                } else if (child.nodeType === 1 && child.tagName !== 'BR') {
                    if (child.classList.contains('shine')) {
                        child.classList.remove('shine');
                        walk(child, 'shine');
                    } else walk(child, extraClass);
                }
            });
        }
        walk(el, '');
        el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    }

    // ============ NÚMEROS CONTANDO ============
    function fmtCount(el, v) {
        var dec = Number(el.dataset.decimals || 0);
        var s = dec ? v.toFixed(dec).replace('.', ',') : String(Math.round(v));
        return (el.dataset.prefix || '') + s + (el.dataset.suffix || '');
    }
    function runCount(el) {
        var target = Number(el.dataset.count);
        if (!isFinite(target)) return;
        if (reduced) { el.textContent = fmtCount(el, target); return; }
        var start = null, dur = 1100;
        function step(t) {
            if (start === null) start = t;
            var p = Math.min(1, (t - start) / dur);
            var eased = 1 - Math.pow(1 - p, 3);
            el.textContent = fmtCount(el, target * eased);
            if (p < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
    }

    // ============ ENTRADAS NA ROLAGEM (uma vez por elemento) ============
    var io = hasIO && !reduced ? new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
            if (!en.isIntersecting) return;
            var el = en.target;
            io.unobserve(el);
            el.classList.add('in');
            var line = el.nextElementSibling;
            if (el.hasAttribute('data-reveal-title') && line && line.classList.contains('title-line')) line.classList.add('in');
            if (el.hasAttribute('data-count')) runCount(el);
            el.querySelectorAll && Array.prototype.forEach.call(el.querySelectorAll('[data-count]'), runCount);
        });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 }) : null;

    function showNow(el) {
        el.classList.add('in');
        var line = el.nextElementSibling;
        if (line && line.classList.contains('title-line')) line.classList.add('in');
    }

    // Registra elementos novos (o app.js chama depois de montar serviços e planos).
    function scan(root) {
        root = root || document;
        Array.prototype.forEach.call(root.querySelectorAll('[data-reveal-title]'), function (el) {
            if (el.dataset.fx) return; el.dataset.fx = '1';
            splitWords(el);
            if (io) io.observe(el); else showNow(el);
        });
        Array.prototype.forEach.call(root.querySelectorAll('[data-reveal]'), function (el) {
            if (el.dataset.fx) return; el.dataset.fx = '1';
            if (io) io.observe(el); else showNow(el);
        });
        Array.prototype.forEach.call(root.querySelectorAll('[data-count]'), function (el) {
            if (el.dataset.fx) return; el.dataset.fx = '1';
            if (!io) return;   // sem animação: o número já está certo no HTML
            el.textContent = fmtCount(el, 0);
            if (!el.closest('[data-reveal]')) io.observe(el);
        });
    }

    // ============ HERO ============
    var heroStarted = false;
    function startHero() {
        if (heroStarted) return;
        heroStarted = true;
        var title = document.getElementById('heroTitle');
        var inner = document.getElementById('heroInner');
        if (title) title.classList.add('in');
        if (inner) inner.classList.add('hero-ready');
    }

    // Fotos do hero: as outras só carregam depois da página pronta, depois trocam com zoom lento.
    function startSlides() {
        var box = document.getElementById('heroMedia');
        if (!box || reduced) return;
        var imgs = box.querySelectorAll('img');
        if (imgs.length < 2) return;
        Array.prototype.forEach.call(imgs, function (img) {
            if (img.dataset.src) { img.srcset = img.dataset.srcset; img.src = img.dataset.src; }
        });
        var cur = 0;
        setInterval(function () {
            if (document.hidden) return;
            var home = document.getElementById('home');
            if (home && home.classList.contains('hidden')) return;
            var next = (cur + 1) % imgs.length;
            if (!imgs[next].complete) return;
            imgs[next].classList.add('on');
            imgs[cur].classList.remove('on');
            cur = next;
        }, 6500);
    }

    // ============ TOPO E LUZ DO HERO ============
    var header = document.getElementById('siteHeader');
    var glow = document.getElementById('heroGlow');
    var ticking = false;
    function onScroll() {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(function () {
            ticking = false;
            var y = window.scrollY || 0;
            if (header) header.classList.toggle('scrolled', y > 24);
            if (glow && !reduced && y < window.innerHeight * 1.2) glow.style.transform = 'translate3d(0,' + (y * 0.35).toFixed(1) + 'px,0)';
        });
    }
    window.addEventListener('scroll', onScroll, { passive: true });

    // ============ ABERTURA COM A LOGO ============
    function runIntro() {
        var intro = document.getElementById('intro');
        if (!html.classList.contains('intro') || !intro) { startHero(); return; }
        try { sessionStorage.setItem('cheresIntro', '1'); } catch (e) {}
        var logo = document.getElementById('introLogo');
        var target = document.getElementById('headerLogo');
        var timers = [];
        var done = false;
        if (target) target.style.opacity = '0';

        function finish() {
            if (done) return;
            done = true;
            timers.forEach(clearTimeout);
            intro.classList.add('leave', 'gone');
            if (target) target.style.opacity = '';
            html.classList.remove('intro');
            startHero();
        }
        function fly() {
            // A logo encolhe e voa até a logo do topo enquanto o preto se abre.
            if (logo && target && target.offsetParent !== null) {
                var a = logo.getBoundingClientRect(), b = target.getBoundingClientRect();
                var s = b.height / a.height;
                var dx = (b.left + b.width / 2) - (a.left + a.width / 2);
                var dy = (b.top + b.height / 2) - (a.top + a.height / 2);
                logo.style.transform = 'translate(' + dx + 'px,' + dy + 'px) scale(' + s + ')';
            }
            intro.classList.add('leave');
            timers.push(setTimeout(startHero, 250));
        }
        timers.push(setTimeout(fly, 1050));
        timers.push(setTimeout(finish, 1750));
        // Só "click": se pulasse no touchstart, o clique seguinte cairia no botão embaixo do dedo.
        intro.addEventListener('click', finish);
        document.addEventListener('keydown', finish, { once: true });
    }

    // ============ INÍCIO ============
    function init() {
        var years = new Date().getFullYear() - 2018;
        Array.prototype.forEach.call(document.querySelectorAll('[data-count-years]'), function (el) { el.textContent = years; el.dataset.count = years; });
        Array.prototype.forEach.call(document.querySelectorAll('.js-years-text'), function (el) { el.textContent = years + ' anos'; });
        var y = document.getElementById('year');
        if (y) y.textContent = new Date().getFullYear();

        splitWords(document.getElementById('heroTitle'));
        scan(document);
        onScroll();
        runIntro();

        // Cartões: ao tocar, sobem e a borda fica dourada (no computador é o :hover).
        document.addEventListener('touchstart', function (e) {
            var card = e.target.closest && e.target.closest('.card-hover');
            Array.prototype.forEach.call(document.querySelectorAll('.card-hover.touched'), function (c) { if (c !== card) c.classList.remove('touched'); });
            if (card) card.classList.add('touched');
        }, { passive: true });

        // Faixas automáticas: tocar pausa/retoma.
        Array.prototype.forEach.call(document.querySelectorAll('[data-autoscroll]'), function (el) {
            el.addEventListener('click', function () { el.classList.toggle('paused'); });
        });
    }

    window.CheresFX = { scan: scan, runCount: runCount, reduced: reduced };
    init();
    if (document.readyState === 'complete') startSlides();
    else window.addEventListener('load', function () { setTimeout(startSlides, 1500); });
})();
