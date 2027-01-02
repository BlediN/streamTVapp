import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
    addDoc,
    collection,
    doc,
    getDoc,
    getDocs,
    getFirestore,
    serverTimestamp,
    updateDoc
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

const firebaseConfig = window.FIREBASE_CONFIG;
let db = null;
let auth = null;
let linkRows = window.DEFAULT_LINKS.map((link, index) => ({
    id: `default-${index}`,
    ...link,
    category: 'Default',
    status: 'default'
}));

const NO_CATEGORY = 'No category';
const CHANNEL_CATEGORIES = [
    'Albanian',
    'Economy',
    'Documentary',
    'Entertainment',
    'Kids',
    'Lifestyle',
    'Movies',
    'Music',
    'News',
    'Sports',
    'Technology',
    'Travel',
    'U.S. News',
    'Weather',
    'World News'
];
const compareText = (first, second) => first.localeCompare(second, undefined, {
    numeric: true,
    sensitivity: 'base'
});

if (firebaseConfig?.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.apiKey !== 'YOUR_FIREBASE_API_KEY' &&
    firebaseConfig.projectId !== 'YOUR_FIREBASE_PROJECT_ID') {
    try {
        const firebaseApp = initializeApp(firebaseConfig);
        db = getFirestore(firebaseApp);
        auth = getAuth(firebaseApp);
        const snapshot = await getDocs(collection(db, 'links'));
        const linksByUrl = new Map(linkRows.map(link => [link.link, link]));
        snapshot.forEach(linkDocument => {
            const data = linkDocument.data();
            if (data.status === 'archived') return;
            if (typeof data.channel !== 'string' ||
                typeof data.link !== 'string' ||
                !['default', 'manual'].includes(data.status)) {
                console.warn(`Ignoring invalid Firestore link document: ${linkDocument.id}`);
                return;
            }
            if (!linksByUrl.has(data.link)) {
                const savedCategory = typeof data.category === 'string' ? data.category.trim() : '';
                linksByUrl.set(data.link, {
                    id: linkDocument.id,
                    channel: data.channel,
                    link: data.link,
                    category: data.status === 'default'
                        ? 'Default'
                        : savedCategory && savedCategory.toLocaleLowerCase() !== 'unknown'
                            ? savedCategory
                            : NO_CATEGORY,
                    status: data.status
                });
            }
        });
        linkRows = [...linksByUrl.values()];
    } catch (error) {
        console.warn('Could not load Firestore links; using the built-in default links.', error);
    }
} else {
    console.warn('Firebase is not configured; using the built-in default links.');
}

const BASE_W = 1280;
const BASE_H = 720;
const LOAD_DELAY = 1500;
const RSS_EMPTY_FEED_RETENTION = 60 * 60 * 1000;
const NEWS_STORY_INTERVAL = 6 * 1000;
const NEWS_REFRESH_SUMMARY_INTERVAL = 2 * 1000;
const RSS_SNAPSHOT_RETRY_INTERVAL = 60 * 1000;
const RSS_SNAPSHOT_POLL_INTERVAL = 60 * 1000;
const RSS_SNAPSHOT_FOCUS_REFRESH_INTERVAL = 60 * 1000;
const BROWSER_FEED_POLL_INTERVAL = 3 * 60 * 1000;
const BROWSER_FEED_CACHE_KEY = 'tv-browser-feed-cache-v1';
const PRESET_STORAGE_PREFIX = 'tv-preset-';
const ACTIVE_PRESET_STORAGE_KEY = 'tv-active-preset';
const EMPTY_PRESET_VALUE = '__empty__';
const DEFAULTS_MIGRATION_KEY = 'tv-preset-3-defaults-migration';
const IFRAME_DEFAULT_URL = 'https://stream.syritv.al/live/syritv/playlist.m3u8';
const REMOVED_PRESET_URLS = new Set([
    'https://www.youtube.com/watch?v=gCNeDWCI0vo',
    'https://www.youtube.com/watch?v=h3MuIUNCCzI',
    'https://www.youtube.com/watch?v=LuKwFajn37U',
    'https://www.youtube.com/watch?v=bNyUyrR0PHo',
    'https://www.euronews.com/live',
    'https://www.youtube.com/watch?v=9NyxcX3rhQs',
    'https://www.cbsnews.com/newyork/live/',
    'https://www.cbsnews.com/losangeles/live/',
    'https://www.cbsnews.com/chicago/live/',
    'https://www.cbsnews.com/texas/live/',
    'https://www.cbsnews.com/miami/live/',
    'https://www.cbsnews.com/live/'
]);

const presetSelect = document.querySelector('#preset-select');
if (localStorage.getItem(DEFAULTS_MIGRATION_KEY) !== 'v1') {
    window.DEFAULT_PRESETS[2].forEach((url, index) => {
        const key = `${PRESET_STORAGE_PREFIX}2-${index}`;
        if (url.link && localStorage.getItem(key) === EMPTY_PRESET_VALUE) {
            localStorage.removeItem(key);
        }
    });
    localStorage.setItem(DEFAULTS_MIGRATION_KEY, 'v1');
}

const storedPresetIndex = Number(localStorage.getItem(ACTIVE_PRESET_STORAGE_KEY));
const isMobileDevice = window.matchMedia('(max-width: 760px)').matches ||
    window.matchMedia('(pointer: coarse)').matches;
const defaultMobilePresetIndex = 3;
let activePresetIndex = isMobileDevice
    ? defaultMobilePresetIndex
    : (Number.isInteger(storedPresetIndex) &&
        storedPresetIndex >= 0 &&
        storedPresetIndex < window.DEFAULT_PRESETS.length
        ? storedPresetIndex
        : 0);
if (isMobileDevice) {
    localStorage.setItem(ACTIVE_PRESET_STORAGE_KEY, String(defaultMobilePresetIndex));
}
const channelCount = Math.max(6, ...window.DEFAULT_PRESETS.map(preset => preset.length));

function getPresetUrl(presetIndex, channelIndex) {
    const key = `${PRESET_STORAGE_PREFIX}${presetIndex}-${channelIndex}`;
    const saved = localStorage.getItem(key);
    if (saved === EMPTY_PRESET_VALUE) return '';
    if (saved !== null && saved !== '') {
        if (REMOVED_PRESET_URLS.has(saved)) {
            localStorage.setItem(key, EMPTY_PRESET_VALUE);
            return '';
        }
        return saved;
    }

    if (presetIndex === 0) {
        const legacySaved = localStorage.getItem('tv' + channelIndex);
        if (legacySaved) {
            localStorage.setItem(key, legacySaved);
            return legacySaved;
        }
    }

    return window.DEFAULT_PRESETS[presetIndex][channelIndex]?.link || '';
}

function getUrlLibrary() {
    return linkRows;
}

function getLinkByUrl(url) {
    return linkRows.find(link => link.link === url);
}

presetSelect.value = String(activePresetIndex);

// ----- Detect if device is TV / large fullscreen -----
function detectMode() {
    const isFullscreen = window.innerWidth >= 1920 && window.innerHeight >= 1080;
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    return (isFullscreen || coarsePointer) ? 'tv' : 'desktop';
}

const mode = detectMode();

// ----- Embed URL converter -----
function toEmbed(url) {
    try {
        const maybe = url.startsWith('http') ? url : 'https://' + url;
        const u = new URL(maybe);
        if (u.hostname.includes('youtube.com')) {
            const v = u.searchParams.get('v');
            if (v) return 'https://www.youtube.com/embed/' + v;
        }
        if (u.hostname === 'youtu.be') {
            const id = u.pathname.slice(1);
            if (id) return 'https://www.youtube.com/embed/' + id;
        }
        if (u.hostname.includes('twitch.tv') || u.hostname === 'clips.twitch.tv') {
            const parent = window.location.hostname || 'localhost';
            const parts = u.pathname.split('/').filter(Boolean);
            const channel = parts[0] || '';
            if (channel) return 'https://player.twitch.tv/?channel=' + channel + '&parent=' + parent + '&autoplay=true';
        }
        return url;
    } catch {
        return url;
    }
}

// ----- GPU Scaling -----
function updateScale(card) {
    const wrapper = card.querySelector('.scaled-wrapper');
    const viewport = card.querySelector('.scaled-viewport');
    if (!wrapper || !viewport) return;
    const cw = wrapper.clientWidth;
    const ch = wrapper.clientHeight;
    const scale = Math.min(cw / BASE_W, ch / BASE_H, 1);
    viewport.style.transform = `translate3d(0,0,0) scale(${scale})`;
    viewport.style.width = BASE_W + 'px';
    viewport.style.height = BASE_H + 'px';
    viewport.style.top = Math.max(0, (ch - BASE_H * scale) / 2) + 'px';
    viewport.style.left = Math.max(0, (cw - BASE_W * scale) / 2) + 'px';
}

// ----- Card creation -----
function createCard(card, index) {
    const urlBar = document.createElement('div');
    urlBar.className = 'url-bar';

    const input = document.createElement('input');
    input.type = 'text';
    input.setAttribute('aria-label', `URL for channel ${index + 1}`);
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', `url-options-${index}`);
    input.setAttribute('aria-expanded', 'false');
    input.readOnly = true;
    input.setAttribute('aria-haspopup', 'listbox');

    let selectedUrl = '';
    let selectedChannel = '';
    let urlOptionsOpen = false;

    function setInputUrl(url) {
        const link = getLinkByUrl(url);
        selectedUrl = link?.link || '';
        selectedChannel = link?.channel || '';
        input.value = link?.channel || url;
    }

    function getCurrentUrl() {
        const value = input.value.trim();
        return selectedUrl && selectedChannel === value ? selectedUrl : value;
    }

    setInputUrl(getPresetUrl(activePresetIndex, index));

    const urlOptions = document.createElement('div');
    urlOptions.className = 'url-options';
    urlOptions.id = `url-options-${index}`;
    urlOptions.setAttribute('role', 'listbox');
    urlOptions.hidden = true;

    const actions = document.createElement('div');
    actions.className = 'url-actions';

    const addButton = document.createElement('button');
    addButton.className = 'url-list-button';
    addButton.textContent = '+';
    addButton.setAttribute('aria-label', 'Add link to shared list');
    addButton.title = 'Add this URL to the shared Firestore list';

    const editButton = document.createElement('button');
    editButton.className = 'url-list-button';
    editButton.textContent = 'e';
    editButton.setAttribute('aria-label', 'Edit link in shared list');
    editButton.title = 'Edit this shared Firestore link';
    editButton.disabled = !getLinkByUrl(getCurrentUrl());

    const copyButton = document.createElement('button');
    copyButton.className = 'url-list-button';
    copyButton.textContent = 'c';
    copyButton.setAttribute('aria-label', 'Copy URL link');
    copyButton.title = 'Copy this URL link';
    copyButton.disabled = !getCurrentUrl();

    const iptvButton = document.createElement('button');
    iptvButton.className = 'url-list-button';
    iptvButton.textContent = '>';
    iptvButton.setAttribute('aria-label', 'Open URL in IPTV Channels My Channels');
    iptvButton.title = 'Open this URL in IPTV Channels My Channels';
    iptvButton.disabled = !getCurrentUrl();

    const deleteButton = document.createElement('button');
    deleteButton.className = 'url-list-button';
    deleteButton.textContent = 'x';
    deleteButton.setAttribute('aria-label', 'Archive link in shared list');
    deleteButton.title = 'Delete this URL';
    deleteButton.disabled = !getLinkByUrl(getCurrentUrl());

    const loadButton = document.createElement('button');
    loadButton.className = 'load-button';
    loadButton.textContent = 'Load';

    function renderUrlOptions(filter = '') {
        const normalizedFilter = filter.toLocaleLowerCase();
        const links = getUrlLibrary()
            .filter(item =>
                `${item.channel} ${item.link} ${item.category}`
                    .toLocaleLowerCase()
                    .includes(normalizedFilter)
            )
            .sort((first, second) =>
                compareText(first.category, second.category) ||
                compareText(first.channel, second.channel)
            );
        urlOptions.replaceChildren();
        let currentCategory = null;
        let currentGroup = null;
        links.forEach(item => {
            if (item.category !== currentCategory) {
                currentCategory = item.category;
                currentGroup = document.createElement('div');
                currentGroup.className = 'url-option-group';
                currentGroup.setAttribute('role', 'group');
                currentGroup.setAttribute('aria-label', currentCategory);
                const heading = document.createElement('div');
                heading.className = 'url-option-category';
                heading.textContent = `${currentCategory}:`;
                currentGroup.append(heading);
                urlOptions.append(currentGroup);
            }

            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'url-option';
            option.setAttribute('role', 'option');
            const channel = document.createElement('span');
            channel.className = 'url-option-channel';
            channel.textContent = item.channel;
            const separator = document.createElement('span');
            separator.className = 'url-option-separator';
            separator.textContent = ' — ';
            const link = document.createElement('span');
            link.className = 'url-option-link';
            link.textContent = item.link;
            option.append(channel, separator, link);
            option.addEventListener('pointerdown', event => event.preventDefault());
            option.addEventListener('click', () => {
                setInputUrl(item.link);
                editButton.disabled = false;
                copyButton.disabled = false;
                iptvButton.disabled = false;
                deleteButton.disabled = false;
                urlOptionsOpen = false;
                urlOptions.hidden = true;
                input.setAttribute('aria-expanded', 'false');
                input.focus();
            });
            option.addEventListener('keydown', event => {
                const options = [...urlOptions.querySelectorAll('.url-option')];
                const optionIndex = options.indexOf(option);
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    options[optionIndex + 1]?.focus();
                } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (optionIndex === 0) input.focus();
                    else options[optionIndex - 1]?.focus();
                } else if (event.key === 'Escape') {
                    event.preventDefault();
                    urlOptionsOpen = false;
                    urlOptions.hidden = true;
                    input.setAttribute('aria-expanded', 'false');
                    input.focus();
                }
            });
            currentGroup.append(option);
        });
        urlOptions.hidden = !urlOptionsOpen || links.length === 0;
        input.setAttribute('aria-expanded', String(!urlOptions.hidden));
    }

    function closeUrlOptions() {
        urlOptionsOpen = false;
        urlOptions.hidden = true;
        input.setAttribute('aria-expanded', 'false');
    }

    urlBar.append(urlOptions);

    input.addEventListener('input', () => {
        const value = input.value.trim();
        const selectedLink = getLinkByUrl(value);
        if (selectedLink) {
            selectedUrl = value;
            selectedChannel = selectedLink.channel;
        } else if (!selectedUrl) {
            selectedChannel = '';
        }
        editButton.disabled = !getLinkByUrl(selectedUrl);
        copyButton.disabled = !getCurrentUrl();
        iptvButton.disabled = !getCurrentUrl();
        deleteButton.disabled = !getLinkByUrl(selectedUrl);
        urlOptionsOpen = true;
        renderUrlOptions(value);
    });
    let lastSelectorTap = 0;
    input.addEventListener('pointerup', event => {
        event.preventDefault();
        const now = Date.now();
        const isDoubleTap = now - lastSelectorTap < 350;
        lastSelectorTap = now;

        if (isDoubleTap) {
            input.readOnly = false;
            input.focus();
            input.select();
            urlOptionsOpen = true;
            renderUrlOptions(input.value);
            return;
        }

        input.readOnly = true;
        if (urlOptionsOpen) {
            closeUrlOptions();
        } else {
            urlOptionsOpen = true;
            renderUrlOptions();
        }
    });
    input.addEventListener('blur', () => {
        setTimeout(() => {
            if (document.activeElement === input || urlOptions.contains(document.activeElement)) return;
            closeUrlOptions();
        }, 0);
    });
    input.addEventListener('keydown', event => {
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!urlOptionsOpen) {
                urlOptionsOpen = true;
                renderUrlOptions();
            }
            urlOptions.querySelector('.url-option')?.focus();
        } else if (event.key === 'Escape' && urlOptionsOpen) {
            event.preventDefault();
            closeUrlOptions();
        }
    });

    actions.append(addButton, editButton, copyButton, iptvButton, deleteButton, loadButton);
    urlBar.insertBefore(input, urlOptions);
    urlBar.append(actions);

    const wrapper = document.createElement('div');
    wrapper.className = 'scaled-wrapper';
    const viewport = document.createElement('div');
    viewport.className = 'scaled-viewport';
    wrapper.append(viewport);

    card.append(wrapper);
    if (mode === 'desktop' || window.matchMedia('(max-width: 760px)').matches) {
        card.append(urlBar);
    }

    function unload() {
        window.tvHls?.destroy(viewport);
        viewport.innerHTML = '';
    }

    function load(url) {
        const value = url.trim();
        localStorage.setItem(
            `${PRESET_STORAGE_PREFIX}${activePresetIndex}-${index}`,
            value || EMPTY_PRESET_VALUE
        );
        if (!value) {
            unload();
            return;
        }
        unload();
        if (value === IFRAME_DEFAULT_URL) {
            const iframe = document.createElement('iframe');
            iframe.src = value;
            iframe.width = BASE_W;
            iframe.height = BASE_H;
            iframe.loading = 'lazy';
            iframe.setAttribute('allowfullscreen', '');
            iframe.setAttribute('allow', 'autoplay;fullscreen;encrypted-media');
            viewport.append(iframe);
            requestAnimationFrame(() => updateScale(card));
            return;
        }
        if (window.tvHls?.isHlsUrl(value)) {
            window.tvHls.mount(viewport, value);
            requestAnimationFrame(() => updateScale(card));
            return;
        }
        const safe = toEmbed(value);
        const iframe = document.createElement('iframe');
        iframe.src = safe;
        iframe.width = BASE_W;
        iframe.height = BASE_H;
        iframe.loading = 'lazy';
        iframe.setAttribute('allowfullscreen', '');
        iframe.setAttribute('allow', 'autoplay;fullscreen;encrypted-media');
        viewport.append(iframe);
        requestAnimationFrame(() => updateScale(card));
    }

    loadButton.onclick = () => load(getCurrentUrl());
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') load(getCurrentUrl());
    });

    addButton.onclick = () => { void addUrlToLibrary(controller); };
    editButton.onclick = () => { void editUrlInLibrary(controller); };
    copyButton.onclick = () => { void copyUrlLink(controller, copyButton); };
    iptvButton.onclick = () => openUrlInIptv(controller);
    deleteButton.onclick = () => { void deleteUrlFromLibrary(controller); };

    const controller = {
        card,
        input,
        addButton,
        editButton,
        copyButton,
        iptvButton,
        deleteButton,
        renderUrlOptions,
        closeUrlOptions,
        load,
        unload,
        get selectedUrl() { return selectedUrl; },
        set selectedUrl(value) { selectedUrl = value; },
        get selectedChannel() { return selectedChannel; },
        set selectedChannel(value) { selectedChannel = value; },
        get currentUrl() { return getCurrentUrl(); },
        set inputUrl(value) { setInputUrl(value); }
    };
    return controller;
}

function refreshUrlLibrary() {
    controllers.forEach(controller => {
        controller.editButton.disabled = !getLinkByUrl(controller.selectedUrl);
        controller.copyButton.disabled = !controller.currentUrl;
        controller.iptvButton.disabled = !controller.currentUrl;
        controller.deleteButton.disabled = !getLinkByUrl(
            controller.selectedUrl || controller.currentUrl
        );
        controller.renderUrlOptions(controller.input.value.trim());
    });
}

function openUrlInIptv(controller) {
    const url = controller.currentUrl;
    if (!url) return;

    if (activePresetIndex !== 2) {
        presetSelect.value = '2';
        presetSelect.dispatchEvent(new Event('change'));
    }

    const savedTab = document.querySelector('.iptv-view-tabs button[data-view="saved"]');
    if (iptvView !== 'saved') savedTab?.click();
    else {
        iptvView = 'saved';
        document.querySelectorAll('.iptv-view-tabs button').forEach(tab => {
            tab.classList.toggle('active', tab === savedTab);
        });
        populateIptvCategories();
        renderIptvChannels();
    }

    const link = getLinkByUrl(url);
    const savedEntry = getSavedIptvEntries().find(entry => entry.url === url);
    const entry = savedEntry || {
        name: link?.channel || controller.selectedChannel || url,
        logo: '',
        group: link?.category || 'Saved channel',
        url,
        source: 'saved'
    };
    selectIptvChannel(entry);
}

async function copyUrlLink(controller, button) {
    const url = controller.currentUrl;
    if (!url) return;
    try {
        await navigator.clipboard.writeText(url);
    } catch {
        const textarea = document.createElement('textarea');
        textarea.value = url;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.append(textarea);
        textarea.select();
        const copied = document.execCommand('copy');
        textarea.remove();
        if (!copied) {
            window.alert('Could not copy the URL link.');
            return;
        }
    }
    button.textContent = '✓';
    button.title = 'URL copied';
    window.setTimeout(() => {
        button.textContent = 'c';
        button.title = 'Copy this URL link';
    }, 1200);
}

let adminPasswordDialog;
let resolveAdminAccess;

function promptForAdminAccess({ channelName = null, link = null, categoryName = null } = {}) {
    if (adminPasswordDialog?.open) return Promise.resolve(null);

    if (!adminPasswordDialog) {
        adminPasswordDialog = document.createElement('dialog');
        adminPasswordDialog.className = 'password-dialog';
        adminPasswordDialog.setAttribute('aria-labelledby', 'admin-dialog-title');

        const form = document.createElement('form');
        form.className = 'password-dialog-form';
        form.addEventListener('submit', event => {
            event.preventDefault();
            if (channelInput.required && !channelInput.value.trim()) {
                channelInput.focus();
                return;
            }
            if (categorySelect.required && !categorySelect.value) {
                categorySelect.focus();
                return;
            }
            if (linkInput.required && !linkInput.value.trim()) {
                linkInput.focus();
                return;
            }
            if (!passwordInput.value.trim()) {
                passwordInput.focus();
                return;
            }
            adminPasswordDialog.close('submit');
        });

        const title = document.createElement('h2');
        title.id = 'admin-dialog-title';

        const channelLabel = document.createElement('label');
        channelLabel.htmlFor = 'admin-channel-name-input';
        channelLabel.textContent = 'Channel name:';

        const channelInput = document.createElement('input');
        channelInput.id = 'admin-channel-name-input';
        channelInput.type = 'text';
        channelInput.autocomplete = 'off';
        channelInput.maxLength = 100;
        channelInput.placeholder = 'Enter a channel name';

        const categoryLabel = document.createElement('label');
        categoryLabel.htmlFor = 'admin-channel-category-select';
        categoryLabel.textContent = 'Category:';

        const categorySelect = document.createElement('select');
        categorySelect.id = 'admin-channel-category-select';

        const linkLabel = document.createElement('label');
        linkLabel.htmlFor = 'admin-channel-link-input';
        linkLabel.textContent = 'Link:';

        const linkInput = document.createElement('input');
        linkInput.id = 'admin-channel-link-input';
        linkInput.type = 'url';
        linkInput.autocomplete = 'off';
        linkInput.maxLength = 2048;
        linkInput.placeholder = 'https://example.com';

        const passwordLabel = document.createElement('label');
        passwordLabel.htmlFor = 'admin-password-input';

        const passwordInput = document.createElement('input');
        passwordInput.id = 'admin-password-input';
        passwordInput.type = 'password';
        passwordInput.autocomplete = 'current-password';
        passwordInput.required = true;

        const buttons = document.createElement('div');
        buttons.className = 'password-dialog-actions';

        const cancelButton = document.createElement('button');
        cancelButton.type = 'button';
        cancelButton.textContent = 'Cancel';
        cancelButton.addEventListener('click', () => adminPasswordDialog.close('cancel'));

        const submitButton = document.createElement('button');
        submitButton.type = 'submit';

        buttons.append(cancelButton, submitButton);
        form.append(
            title,
            channelLabel,
            channelInput,
            categoryLabel,
            categorySelect,
            linkLabel,
            linkInput,
            passwordLabel,
            passwordInput,
            buttons
        );
        adminPasswordDialog.append(form);
        document.body.append(adminPasswordDialog);
        adminPasswordDialog.addEventListener('close', () => {
            const password = passwordInput.value;
            const enteredChannelName = channelInput.value.trim();
            const enteredCategoryName = categorySelect.value;
            const enteredLink = linkInput.value.trim();
            passwordInput.value = '';
            channelInput.value = '';
            linkInput.value = '';
            resolveAdminAccess?.(
                adminPasswordDialog.returnValue === 'submit' && password.trim() &&
                    (!channelInput.required ||
                        (enteredChannelName && enteredCategoryName))
                    && (!linkInput.required || enteredLink)
                    ? {
                        password,
                        channelName: enteredChannelName,
                        categoryName: enteredCategoryName,
                        link: enteredLink
                    }
                    : null
            );
            resolveAdminAccess = null;
        });
    }

    return new Promise(resolve => {
        const channelInput = adminPasswordDialog.querySelector('#admin-channel-name-input');
        const categoryLabel = adminPasswordDialog.querySelector('label[for="admin-channel-category-select"]');
        const categorySelect = adminPasswordDialog.querySelector('#admin-channel-category-select');
        const linkLabel = adminPasswordDialog.querySelector('label[for="admin-channel-link-input"]');
        const linkInput = adminPasswordDialog.querySelector('#admin-channel-link-input');
        const passwordInput = adminPasswordDialog.querySelector('#admin-password-input');
        const title = adminPasswordDialog.querySelector('#admin-dialog-title');
        const channelLabel = adminPasswordDialog.querySelector('label[for="admin-channel-name-input"]');
        const passwordLabel = adminPasswordDialog.querySelector('label[for="admin-password-input"]');
        const submitButton = adminPasswordDialog.querySelector('button[type="submit"]');
        const includeChannelName = channelName !== null;
        const includeLink = link !== null;

        title.textContent = includeLink
            ? 'Edit channel link'
            : includeChannelName ? 'Add channel link' : 'Admin password';
        channelLabel.hidden = !includeChannelName;
        channelInput.hidden = !includeChannelName;
        channelInput.required = includeChannelName;
        channelInput.value = includeChannelName ? channelName : '';
        categoryLabel.hidden = !includeChannelName;
        categorySelect.hidden = !includeChannelName;
        categorySelect.required = includeChannelName;
        linkLabel.hidden = !includeLink;
        linkInput.hidden = !includeLink;
        linkInput.required = includeLink;
        linkInput.value = includeLink ? link : '';
        categorySelect.replaceChildren();
        const noCategoryOption = document.createElement('option');
        noCategoryOption.value = '';
        noCategoryOption.textContent = 'Select a category';
        noCategoryOption.disabled = true;
        noCategoryOption.selected = true;
        categorySelect.append(noCategoryOption);
        if (includeLink) {
            const noCategoryOption = document.createElement('option');
            noCategoryOption.value = NO_CATEGORY;
            noCategoryOption.textContent = NO_CATEGORY;
            categorySelect.append(noCategoryOption);
        }
        [...CHANNEL_CATEGORIES].sort(compareText).forEach(category => {
            const option = document.createElement('option');
            option.value = category;
            option.textContent = category;
            categorySelect.append(option);
        });
        categorySelect.value = categoryName || '';
        passwordLabel.textContent = includeChannelName
            ? includeLink
                ? 'Enter admin password to edit this channel:'
                : 'Enter admin password to add this channel:'
            : 'Enter admin password to proceed:';
        submitButton.textContent = includeLink
            ? 'Save changes'
            : includeChannelName ? 'Add channel' : 'Continue';

        resolveAdminAccess = resolve;
        adminPasswordDialog.showModal();
        (includeLink ? linkInput : includeChannelName ? channelInput : passwordInput).focus();
    });
}

async function verifyAdminPassword(password) {
    if (!db) throw new Error('Firebase is not configured. Update firebase-config.js first.');
    const adminDocument = await getDoc(doc(db, 'config', 'admin'));
    if (!adminDocument.exists() || typeof adminDocument.data().passwordHash !== 'string') {
        throw new Error('Firestore config/admin must contain a passwordHash string.');
    }
    const passwordBytes = new TextEncoder().encode(password);
    const digest = await crypto.subtle.digest('SHA-256', passwordBytes);
    const enteredHash = [...new Uint8Array(digest)]
        .map(byte => byte.toString(16).padStart(2, '0'))
        .join('');
    if (enteredHash !== adminDocument.data().passwordHash.toLowerCase()) {
        window.alert('Incorrect password!');
        return false;
    }
    return true;
}

async function authenticateWrite() {
    if (!auth) throw new Error('Firebase Auth is not configured.');
    await signInAnonymously(auth);
}

function showLinkOperationError(error) {
    console.error('Firestore link operation failed.', error);
    window.alert(`Could not update the shared links: ${error.message}`);
}

async function addUrlToLibrary(controller) {
    const value = controller.currentUrl;
    if (!value) return;
    const channelName = controller.selectedUrl === value ? controller.selectedChannel : '';
    const credentials = await promptForAdminAccess({ channelName });
    if (!credentials) return;

    try {
        if (!await verifyAdminPassword(credentials.password)) return;
        if (getLinkByUrl(value)) {
            window.alert('This link is already in the shared list.');
            return;
        }
        const parsedLink = new URL(value);
        if (!['http:', 'https:'].includes(parsedLink.protocol)) {
            throw new Error('Enter a link that starts with http:// or https://.');
        }
        const channel = credentials.channelName;
        const category = credentials.categoryName;
        await authenticateWrite();
        const linkDocument = await addDoc(collection(db, 'links'), {
            channel,
            link: value,
            category,
            status: 'manual'
        });
        linkRows.push({ id: linkDocument.id, channel, link: value, category, status: 'manual' });
        controller.inputUrl = value;
        refreshUrlLibrary();
    } catch (error) {
        showLinkOperationError(error);
    }
}

async function editUrlInLibrary(controller) {
    const targetUrl = controller.selectedUrl;
    const link = getLinkByUrl(targetUrl);
    if (!link) return;
    if (link.status === 'default') {
        window.alert('This is a permanent default row and cannot be edited.');
        return;
    }

    let initialLink = controller.currentUrl;
    try {
        const parsed = new URL(initialLink);
        if (!['http:', 'https:'].includes(parsed.protocol)) initialLink = targetUrl;
    } catch {
        initialLink = targetUrl;
    }
    const credentials = await promptForAdminAccess({
        channelName: link.channel,
        link: initialLink,
        categoryName: link.category
    });
    if (!credentials) return;

    try {
        if (!await verifyAdminPassword(credentials.password)) return;
        const editedLink = credentials.link.trim();
        const parsedLink = new URL(editedLink);
        if (!['http:', 'https:'].includes(parsedLink.protocol)) {
            throw new Error('Enter a link that starts with http:// or https://.');
        }
        const duplicate = getLinkByUrl(editedLink);
        if (duplicate && duplicate.id !== link.id) {
            window.alert('This link is already in the shared list.');
            return;
        }
        await authenticateWrite();
        await updateDoc(doc(db, 'links', link.id), {
            channel: credentials.channelName,
            link: editedLink,
            category: credentials.categoryName
        });
        linkRows = linkRows.map(item => item.id === link.id
            ? {
                ...item,
                channel: credentials.channelName,
                link: editedLink,
                category: credentials.categoryName
            }
            : item
        );
        controller.inputUrl = editedLink;
        refreshUrlLibrary();
    } catch (error) {
        showLinkOperationError(error);
    }
}

async function deleteUrlFromLibrary(controller) {
    const credentials = await promptForAdminAccess();
    if (!credentials) return;

    const url = controller.selectedUrl || controller.currentUrl;
    if (!url) return;

    try {
        if (!await verifyAdminPassword(credentials.password)) return;
        const link = getLinkByUrl(url);
        if (!link) return;
        if (link.status === 'default') {
            window.alert('This is a permanent default row and cannot be deleted.');
            return;
        }
        await authenticateWrite();
        await updateDoc(doc(db, 'links', link.id), {
            status: 'archived',
            archivedAt: serverTimestamp()
        });
        linkRows = linkRows.filter(item => item.id !== link.id);

        for (let presetIndex = 0; presetIndex < window.DEFAULT_PRESETS.length; presetIndex++) {
            for (let index = 0; index < channelCount; index++) {
                if (getPresetUrl(presetIndex, index) === url) {
                    localStorage.setItem(
                        `${PRESET_STORAGE_PREFIX}${presetIndex}-${index}`,
                        EMPTY_PRESET_VALUE
                    );
                }
            }
        }

        controllers.forEach(current => {
            if (current.selectedUrl === url) {
                current.inputUrl = '';
                current.unload();
                current.selectedUrl = '';
                current.selectedChannel = '';
            } else if (current.currentUrl === url) {
                current.inputUrl = '';
                current.unload();
            }
        });
        refreshUrlLibrary();
    } catch (error) {
        showLinkOperationError(error);
    }
}

// ----- Initialize cards -----
const grid = document.querySelector('.grid');
const newsPanel = document.querySelector('#news-panel');
const newsPanelToggle = document.querySelector('#news-panel-toggle');
const newsPanelClose = document.querySelector('#news-panel-close');
const newsPanelStatus = document.querySelector('#news-panel-status');
const newsPostList = document.querySelector('#news-post-list');
const controllers = [];
for (let i = 0; i < channelCount; i++) {
    const card = document.createElement('div');
    card.className = 'tv';
    grid.append(card);
    controllers.push(createCard(card, i));
}

refreshUrlLibrary();

const cards = grid.querySelectorAll('.tv');

function setNewsPanelOpen(isOpen) {
    newsPanel.hidden = !isOpen;
    document.body.classList.toggle('news-panel-open', isOpen);
    newsPanelToggle.setAttribute('aria-expanded', String(isOpen));
    newsPanelToggle.textContent = isOpen ? 'Hide posts' : 'Show posts';
}

const iptvBrowser = document.querySelector('#iptv-browser');
const iptvSearch = document.querySelector('#iptv-search');
const iptvCategory = document.querySelector('#iptv-category');
const iptvStatus = document.querySelector('#iptv-status');
const iptvChannelList = document.querySelector('#iptv-channel-list');
const iptvPlayer = document.querySelector('#iptv-player');
const iptvSelectedName = document.querySelector('#iptv-selected-name');
const iptvSelectedMeta = document.querySelector('#iptv-selected-meta');
const iptvFavorite = document.querySelector('#iptv-favorite');
const iptvWallSlot = document.querySelector('#iptv-wall-slot');
const iptvOpenWall = document.querySelector('#iptv-open-wall');
const iptvDirectLinkRow = document.querySelector('#iptv-direct-link-row');
const iptvDirectLink = document.querySelector('#iptv-direct-link');
const iptvCopyLink = document.querySelector('#iptv-copy-link');
const iptvOpenLink = document.querySelector('#iptv-open-link');
const iptvPlayerMode = document.querySelector('#iptv-player-mode');

const IPTV_CATALOG_URL = 'https://iptv-org.github.io/iptv/index.m3u';
const IPTV_CACHE_KEY = 'tv-iptv-catalog-v1';
const IPTV_CACHE_MAX_AGE = 6 * 60 * 60 * 1000;
const IPTV_FAVORITES_KEY = 'tv-iptv-favorites';
const IPTV_RECENT_KEY = 'tv-iptv-recent';
const IPTV_PLAYER_MODES_KEY = 'tv-iptv-player-modes';
let iptvEntries = [];
let iptvSelected = null;
let iptvView = 'all';
let iptvRenderedCount = 0;
let iptvLoadPromise = null;

function getSavedIptvEntries() {
    const savedUrls = new Set();
    linkRows.forEach(link => {
        if (link.link) savedUrls.add(link.link);
    });
    window.DEFAULT_LINKS.forEach(link => {
        if (link.link) savedUrls.add(link.link);
    });

    return [...savedUrls].map(url => {
        const link = linkRows.find(item => item.link === url) ||
            window.DEFAULT_LINKS.find(item => item.link === url);
        return {
            name: link?.channel || url,
            id: '',
            logo: '',
            group: link?.category === 'Default' ? 'Defaults' : (link?.category || 'Saved channels'),
            url,
            source: 'saved'
        };
    });
}

function readStringArray(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
    } catch {
        return [];
    }
}

function readIptvCatalogCache() {
    try {
        const cached = JSON.parse(localStorage.getItem(IPTV_CACHE_KEY) || 'null');
        if (cached && Array.isArray(cached.entries) &&
            Date.now() - cached.updatedAt < IPTV_CACHE_MAX_AGE) {
            return cached.entries;
        }
    } catch {
        // Ignore invalid cache data.
    }
    return null;
}

function getAttribute(line, name) {
    const match = line.match(new RegExp(`${name}="([^"]*)"`, 'i'));
    return match?.[1]?.trim() || '';
}

function parseIptvCatalog(text) {
    const entries = [];
    let current = null;

    text.split(/\r?\n/).forEach(rawLine => {
        const line = rawLine.trim();
        if (line.startsWith('#EXTINF')) {
            const nameIndex = line.lastIndexOf(',');
            current = {
                name: nameIndex >= 0 ? line.slice(nameIndex + 1).trim() : 'Unknown channel',
                id: getAttribute(line, 'tvg-id'),
                logo: getAttribute(line, 'tvg-logo'),
                group: getAttribute(line, 'group-title') || 'Uncategorized'
            };
        } else if (line && current && !line.startsWith('#')) {
            try {
                if (/^https?:\/\//i.test(line)) {
                    entries.push({ ...current, url: new URL(line).href });
                }
            } catch {
                // Ignore malformed URLs.
            }
            current = null;
        }
    });

    return entries;
}

async function ensureIptvLoaded() {
    if (iptvEntries.length) return iptvEntries;
    if (iptvLoadPromise) return iptvLoadPromise;

    iptvLoadPromise = (async () => {
        iptvStatus.textContent = 'Loading IPTV catalog…';
        const cached = readIptvCatalogCache();
        if (cached?.length) {
            iptvEntries = cached;
        } else {
            const response = await fetch(IPTV_CATALOG_URL, { cache: 'no-cache' });
            if (!response.ok) throw new Error(`Catalog request failed (${response.status}).`);
            iptvEntries = parseIptvCatalog(await response.text());
            try {
                localStorage.setItem(IPTV_CACHE_KEY, JSON.stringify({
                    updatedAt: Date.now(),
                    entries: iptvEntries
                }));
            } catch {
                // Continue without a persistent cache if storage is unavailable/full.
            }
        }
        populateIptvCategories();
        iptvStatus.textContent = `${iptvEntries.length.toLocaleString()} channels`;
        renderIptvChannels();
        return iptvEntries;
    })();

    try {
        return await iptvLoadPromise;
    } catch (error) {
        console.error('Could not load IPTV catalog.', error);
        iptvStatus.textContent = `Could not load the catalog: ${error.message}`;
        iptvLoadPromise = null;
        return [];
    }
}

function populateIptvCategories() {
    const selected = iptvCategory.value;
    const categoryEntries = iptvView === 'saved' ? getSavedIptvEntries() : iptvEntries;
    const categories = [...new Set(categoryEntries.map(entry => entry.group))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
    iptvCategory.replaceChildren(new Option('All categories', ''));
    categories.forEach(category => iptvCategory.append(new Option(category, category)));
    iptvCategory.value = categories.includes(selected) ? selected : '';
}

function getFilteredIptvEntries() {
    const query = iptvSearch.value.trim().toLocaleLowerCase();
    const category = iptvCategory.value;
    const favorites = new Set(readStringArray(IPTV_FAVORITES_KEY));
    const recent = readStringArray(IPTV_RECENT_KEY);

    const entries = iptvView === 'saved'
        ? getSavedIptvEntries()
        : iptvEntries;

    return entries.filter(entry => {
        if (category && entry.group !== category) return false;
        if (iptvView === 'favorites' && !favorites.has(entry.url)) return false;
        if (iptvView === 'recent' && !recent.includes(entry.url)) return false;
        return !query ||
            entry.name.toLocaleLowerCase().includes(query) ||
            entry.group.toLocaleLowerCase().includes(query);
    }).sort((a, b) => {
        if (iptvView === 'recent') {
            return recent.indexOf(a.url) - recent.indexOf(b.url);
        }
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });
}

function appendIptvChannel(entry) {
    const button = document.createElement('div');
    button.className = 'iptv-channel';
    button.classList.toggle('selected', iptvSelected?.url === entry.url);

    const marker = document.createElement('span');
    marker.className = 'iptv-channel-marker';
    marker.textContent = entry.name.slice(0, 1).toLocaleUpperCase();
    const text = document.createElement('span');
    const name = document.createElement('span');
    name.className = 'iptv-channel-name';
    name.textContent = entry.name;
    const meta = document.createElement('span');
    meta.className = 'iptv-channel-meta';
    meta.textContent = entry.group;
    text.append(name, meta);

    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'iptv-channel-favorite';
    const favorites = new Set(readStringArray(IPTV_FAVORITES_KEY));
    const isFavorite = favorites.has(entry.url);
    star.textContent = isFavorite ? '★' : '☆';
    star.setAttribute('aria-label', isFavorite ? `Remove ${entry.name} from favorites` : `Add ${entry.name} to favorites`);
    star.classList.toggle('active', isFavorite);

    const selectButton = document.createElement('button');
    selectButton.type = 'button';
    selectButton.className = 'iptv-channel-select';
    selectButton.append(marker, text);
    selectButton.addEventListener('click', () => selectIptvChannel(entry));

    star.addEventListener('click', event => {
        event.stopPropagation();
        const favorites = readStringArray(IPTV_FAVORITES_KEY);
        const nextFavorites = favorites.includes(entry.url)
            ? favorites.filter(url => url !== entry.url)
            : [entry.url, ...favorites];
        localStorage.setItem(IPTV_FAVORITES_KEY, JSON.stringify(nextFavorites));
        const nowFavorite = nextFavorites.includes(entry.url);
        star.textContent = nowFavorite ? '★' : '☆';
        star.classList.toggle('active', nowFavorite);
        star.setAttribute('aria-label', nowFavorite ? `Remove ${entry.name} from favorites` : `Add ${entry.name} to favorites`);
        if (iptvView === 'favorites') renderIptvChannels();
        if (iptvSelected?.url === entry.url) updateIptvFavoriteButton();
    });

    button.append(selectButton, star);
    iptvChannelList.append(button);
}

function renderIptvChannels() {
    iptvRenderedCount = 0;
    iptvChannelList.replaceChildren();
    const entries = getFilteredIptvEntries();
    const pageSize = 100;

    function appendPage() {
        entries.slice(iptvRenderedCount, iptvRenderedCount + pageSize).forEach(appendIptvChannel);
        iptvRenderedCount = Math.min(entries.length, iptvRenderedCount + pageSize);
        iptvChannelList.querySelector('.iptv-load-more')?.remove();
        if (iptvRenderedCount < entries.length) {
            const loadMore = document.createElement('button');
            loadMore.type = 'button';
            loadMore.className = 'iptv-load-more';
            loadMore.textContent = `Load more (${entries.length - iptvRenderedCount})`;
            loadMore.addEventListener('click', appendPage);
            iptvChannelList.append(loadMore);
        }
    }

    if (!entries.length) {
        iptvStatus.textContent = 'No matching channels.';
    } else {
        iptvStatus.textContent = `${entries.length.toLocaleString()} matching channels`;
        appendPage();
    }
}

function updateIptvFavoriteButton() {
    const favorites = readStringArray(IPTV_FAVORITES_KEY);
    const isFavorite = iptvSelected && favorites.includes(iptvSelected.url);
    iptvFavorite.textContent = isFavorite
        ? 'Remove favorite'
        : 'Favorite';
}

function readIptvPlayerModes() {
    try {
        const modes = JSON.parse(localStorage.getItem(IPTV_PLAYER_MODES_KEY) || '{}');
        return modes && typeof modes === 'object' ? modes : {};
    } catch {
        return {};
    }
}

function mountIptvSelected(mode = iptvPlayerMode.value) {
    if (!iptvSelected) return;
    window.tvHls?.destroy(iptvPlayer);
    iptvPlayer.replaceChildren();

    const isHls = window.tvHls?.isHlsUrl(iptvSelected.url);
    const savedChannelMode = iptvView === 'saved' || iptvSelected.source === 'saved';
    const effectiveMode = mode === 'auto'
        ? (savedChannelMode
            ? (iptvSelected.url === IFRAME_DEFAULT_URL ? 'iframe' : (isHls ? 'hls' : 'iframe'))
            : (isHls ? 'hls' : 'iframe'))
        : mode;

    if (savedChannelMode && iptvSelected.url === IFRAME_DEFAULT_URL &&
        (mode === 'auto' || effectiveMode === 'iframe')) {
        iptvPlayerStatus('Trying iframe playback…');
        const iframe = document.createElement('iframe');
        iframe.src = iptvSelected.url;
        iframe.loading = 'eager';
        iframe.setAttribute('allowfullscreen', '');
        iframe.setAttribute('allow', 'autoplay;fullscreen;encrypted-media');
        iptvPlayer.append(iframe);
        return;
    }

    if (effectiveMode === 'hls' && (isHls || savedChannelMode)) {
        iptvPlayerStatus('Trying HLS.js…');
        window.tvHls.mount(iptvPlayer, iptvSelected.url);
        return;
    }

    if (effectiveMode === 'native') {
        iptvPlayerStatus('Trying browser-native video playback…');
        const video = document.createElement('video');
        video.controls = true;
        video.autoplay = true;
        video.muted = true;
        video.playsInline = true;
        video.src = iptvSelected.url;
        video.addEventListener('error', () => {
            iptvPlayerStatus('Native video playback failed or is unsupported by this browser.');
        }, { once: true });
        iptvPlayer.append(video);
        video.play().catch(() => {});
        return;
    }

    iptvPlayerStatus(effectiveMode === 'iframe'
        ? 'Trying iframe playback…'
        : 'HLS.js was requested, but this URL is not identified as HLS; trying iframe…');
    const iframe = document.createElement('iframe');
    iframe.src = savedChannelMode ? toEmbed(iptvSelected.url) : iptvSelected.url;
    iframe.loading = 'eager';
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('allow', 'autoplay;fullscreen;encrypted-media');
    iptvPlayer.append(iframe);
}

function selectIptvChannel(entry) {
    iptvSelected = entry;
    iptvSelectedName.textContent = entry.name;
    iptvSelectedMeta.textContent = entry.group;
    iptvDirectLinkRow.hidden = false;
    iptvDirectLink.value = entry.url;
    iptvOpenLink.href = entry.url;
    iptvCopyLink.textContent = 'Copy';
    iptvPlayerMode.value = readIptvPlayerModes()[entry.url] || 'auto';
    iptvFavorite.disabled = false;
    iptvOpenWall.disabled = false;
    updateIptvFavoriteButton();

    const recent = readStringArray(IPTV_RECENT_KEY).filter(url => url !== entry.url);
    recent.unshift(entry.url);
    localStorage.setItem(IPTV_RECENT_KEY, JSON.stringify(recent.slice(0, 30)));

    mountIptvSelected(iptvPlayerMode.value);
    iptvChannelList.querySelectorAll('.iptv-channel').forEach(button => {
        button.classList.toggle('selected',
            button.querySelector('.iptv-channel-name')?.textContent === entry.name);
    });
}

function iptvPlayerStatus(message) {
    iptvSelectedMeta.textContent = `${iptvSelected?.group || ''}${iptvSelected?.group ? ' · ' : ''}${message}`;
}

newsPanelToggle.addEventListener('click', () => {
    setNewsPanelOpen(newsPanel.hidden);
});
newsPanelClose.addEventListener('click', () => {
    setNewsPanelOpen(false);
    newsPanelToggle.focus();
});

function updateGridLayout() {
    const iptvMode = activePresetIndex === 2;
    iptvBrowser.hidden = !iptvMode;
    grid.hidden = iptvMode;
    iptvBrowser.style.display = iptvMode ? 'grid' : 'none';
    grid.style.display = iptvMode ? 'none' : '';
    const presetLength = window.DEFAULT_PRESETS[activePresetIndex].length;
    const visibleChannelCount = activePresetIndex === 3
        ? presetLength
        : Math.max(6, presetLength);
    grid.dataset.channelCount = String(visibleChannelCount);
    if (activePresetIndex === 3) {
        const preset = window.DEFAULT_PRESETS[3];
        controllers.forEach((controller, index) => {
            if (preset[index]) {
                controller.inputUrl = preset[index].link;
            }
        });
    }
    controllers.forEach((controller, index) => {
        controller.card.hidden = iptvMode || index >= visibleChannelCount;
    });
    if (iptvMode) void ensureIptvLoaded();
}

updateGridLayout();

iptvSearch.addEventListener('input', renderIptvChannels);
iptvCategory.addEventListener('change', renderIptvChannels);
document.querySelectorAll('.iptv-view-tabs button').forEach(button => {
    button.addEventListener('click', () => {
        iptvView = button.dataset.view;
        document.querySelectorAll('.iptv-view-tabs button').forEach(tab => {
            tab.classList.toggle('active', tab === button);
        });
        if (iptvView === 'saved') {
            populateIptvCategories();
        } else {
            iptvCategory.value = '';
            populateIptvCategories();
        }
        renderIptvChannels();
    });
});

iptvFavorite.addEventListener('click', () => {
    if (!iptvSelected) return;
    const favorites = readStringArray(IPTV_FAVORITES_KEY).filter(url => url !== iptvSelected.url);
    if (!readStringArray(IPTV_FAVORITES_KEY).includes(iptvSelected.url)) {
        favorites.unshift(iptvSelected.url);
    }
    localStorage.setItem(IPTV_FAVORITES_KEY, JSON.stringify(favorites));
    updateIptvFavoriteButton();
    if (iptvView === 'favorites') renderIptvChannels();
});

iptvPlayerMode.addEventListener('change', () => {
    if (!iptvSelected) return;
    const modes = readIptvPlayerModes();
    if (iptvPlayerMode.value === 'auto') {
        delete modes[iptvSelected.url];
    } else {
        modes[iptvSelected.url] = iptvPlayerMode.value;
    }
    localStorage.setItem(IPTV_PLAYER_MODES_KEY, JSON.stringify(modes));
    mountIptvSelected(iptvPlayerMode.value);
});

iptvCopyLink.addEventListener('click', async () => {
    if (!iptvSelected) return;
    try {
        await navigator.clipboard.writeText(iptvSelected.url);
        iptvCopyLink.textContent = 'Copied';
    } catch {
        iptvDirectLink.focus();
        iptvDirectLink.select();
        document.execCommand('copy');
        iptvCopyLink.textContent = 'Copied';
    }
});

iptvOpenWall.addEventListener('click', () => {
    if (!iptvSelected) return;
    const slotIndex = Number(iptvWallSlot.value) - 1;
    activePresetIndex = 0;
    presetSelect.value = '0';
    localStorage.setItem(ACTIVE_PRESET_STORAGE_KEY, '0');
    localStorage.setItem(
        `${PRESET_STORAGE_PREFIX}0-${slotIndex}`,
        iptvSelected.url
    );
    updateGridLayout();
    controllers.forEach((controller, index) => {
        controller.inputUrl = index === slotIndex
            ? iptvSelected.url
            : getPresetUrl(0, index);
        controller.closeUrlOptions();
        controller.unload();
    });
    refreshUrlLibrary();
    loadSequentially();
});

const gridResizeObserver = new ResizeObserver(entries => {
    entries.forEach(({ target }) => updateScale(target));
});
cards.forEach(card => gridResizeObserver.observe(card));

function saveCurrentPreset() {
    controllers.forEach((controller, index) => {
        const value = controller.currentUrl;
        localStorage.setItem(
            `${PRESET_STORAGE_PREFIX}${activePresetIndex}-${index}`,
            value || EMPTY_PRESET_VALUE
        );
    });
}

// ----- Sequential load for performance -----
let loadTimers = [];
function loadSequentially() {
    loadTimers.forEach(clearTimeout);
    loadTimers = [];
    if (activePresetIndex === 2) return;
    controllers.forEach((c, i) => {
        const url = c.currentUrl;
        if (!url) {
            c.unload();
            return;
        }
        loadTimers.push(setTimeout(() => { c.load(url); }, i * LOAD_DELAY));
    });
}

presetSelect.addEventListener('change', () => {
    const nextPresetIndex = Number(presetSelect.value);
    if (!Number.isInteger(nextPresetIndex) || nextPresetIndex < 0) {
        return;
    }
    while (window.DEFAULT_PRESETS.length <= nextPresetIndex) {
        window.DEFAULT_PRESETS.push([]);
    }

    saveCurrentPreset();
    activePresetIndex = nextPresetIndex;
    localStorage.setItem(ACTIVE_PRESET_STORAGE_KEY, String(activePresetIndex));
    updateGridLayout();

    controllers.forEach((controller, index) => {
        controller.inputUrl = getPresetUrl(activePresetIndex, index);
        controller.closeUrlOptions();
        controller.unload();
    });
    refreshUrlLibrary();
    if (nextPresetIndex === 2) void ensureIptvLoaded();
    loadSequentially();
});

// ----- Start -----
if (activePresetIndex === 2) void ensureIptvLoaded();
if (document.readyState === 'complete') {
    loadSequentially();
} else {
    window.addEventListener('load', loadSequentially, { once: true, passive: true });
}

// ----- Resize throttling -----
let resizeTimer;
window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { cards.forEach(updateScale); }, 120);
}, { passive: true });

// ----- Live RSS headlines -----
const newsSource = document.querySelector('.news-source');
const newsHeadline = document.querySelector('.news-headline');
const newsSummary = document.querySelector('.news-summary');
const newsPosted = document.querySelector('.news-posted');
const newsSnapshotUpdated = document.querySelector('.news-snapshot-updated');
const feedStories = new Map();
const emptyFeedSince = new Map();
const browserRssFeeds = window.DEFAULT_RSS_FEEDS.filter(feed => feed.browserFetch === true);
const browserRssFeedsByUrl = new Map(browserRssFeeds.map(feed => [feed.url, feed]));
const warnedBrowserFeedUrls = new Set();
let newsStories = [];
let newsSnapshotUpdatedAt = 0;
let browserFeedsUpdatedAt = 0;
let currentStoryIndex = -1;
let currentStory = null;
let newsStoryTimer;
let newsRefreshInProgress = false;
let newsRefreshQueued = false;
let newsRefreshQueuedWithSummary = false;
let lastSnapshotFetchStartedAt = 0;
let lastBrowserFeedFetchStartedAt = 0;
let browserFeedRefreshInProgress = false;

function formatLocalDateTime(timestamp, includeSeconds = false) {
    const date = new Date(timestamp);
    if (!Number.isFinite(date.getTime())) return '';
    const dateText = new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium'
    }).format(date);
    const timeText = new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
        ...(includeSeconds ? { second: '2-digit' } : {})
    }).format(date);
    return `${dateText}, ${timeText}`;
}

function updateSnapshotUpdatedTime(snapshot) {
    const generatedAt = Date.parse(snapshot?.generatedAt || '');
    if (!Number.isFinite(generatedAt)) return;

    const generatedDate = new Date(generatedAt);
    newsSnapshotUpdatedAt = generatedAt;
    newsSnapshotUpdated.dateTime = generatedDate.toISOString();
    newsSnapshotUpdated.textContent = `Snapshot ${formatLocalDateTime(generatedDate)}`;
    newsSnapshotUpdated.setAttribute('aria-label', `RSS snapshot ${formatLocalDateTime(generatedDate)}`);
    newsSnapshotUpdated.hidden = false;
}

async function fetchFeedSnapshot() {
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 15 * 1000);
    try {
        const snapshotUrl = new URL('feeds.json', document.baseURI);
        snapshotUrl.searchParams.set('updated', String(Date.now()));
        const response = await fetch(snapshotUrl, {
            signal: abortController.signal,
            cache: 'no-store'
        });
        if (!response.ok) {
            throw new Error(`Feed snapshot request failed with status ${response.status}.`);
        }
        const snapshot = await response.json();
        if (!snapshot || !Array.isArray(snapshot.feeds)) {
            throw new Error('The feed snapshot has an invalid format.');
        }
        return snapshot;
    } finally {
        clearTimeout(timeout);
    }
}

function getXmlChildText(element, names) {
    const child = [...element.children].find(candidate =>
        names.includes(candidate.localName.toLocaleLowerCase())
    );
    return child?.textContent?.trim() || '';
}

function cleanBrowserFeedSummary(summary) {
    if (!summary) return '';
    const summaryDocument = new DOMParser().parseFromString(summary, 'text/html');
    const text = summaryDocument.body.textContent.replace(/\s+/g, ' ').trim();
    return text.length <= 320 ? text : `${text.slice(0, 317).trimEnd()}…`;
}

async function fetchBrowserFeed(feed) {
    const abortController = new AbortController();
    const timeout = setTimeout(() => abortController.abort(), 15 * 1000);
    try {
        const response = await fetch(feed.url, {
            signal: abortController.signal,
            cache: 'no-store'
        });
        if (!response.ok) {
            throw new Error(`Feed request failed with status ${response.status}.`);
        }

        const xmlText = await response.text();
        const fetchedAt = Date.now();
        const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
        if (xml.documentElement.localName.toLocaleLowerCase() === 'parsererror' ||
            xml.getElementsByTagName('parsererror').length > 0) {
            throw new Error('Feed response is not valid XML.');
        }

        const entries = [
            ...xml.getElementsByTagName('item'),
            ...xml.getElementsByTagName('entry')
        ];
        const seenLinks = new Set();
        return entries.map(entry => {
            const title = getXmlChildText(entry, ['title']);
            const linkElement = [...entry.children].find(child =>
                child.localName.toLocaleLowerCase() === 'link' &&
                (!child.getAttribute('rel') || child.getAttribute('rel') === 'alternate')
            );
            const linkText = linkElement?.getAttribute('href') || linkElement?.textContent?.trim() || '';
            let link = '';
            try {
                const parsedLink = new URL(linkText, feed.url);
                if (['http:', 'https:'].includes(parsedLink.protocol)) link = parsedLink.href;
            } catch {
                return null;
            }
            if (!title || !link || seenLinks.has(link)) return null;
            seenLinks.add(link);

            const publishedText = getXmlChildText(entry, [
                'pubdate',
                'published',
                'updated',
                'date',
                'issued',
                'created'
            ]);
            const published = Date.parse(publishedText);
            const summary = getXmlChildText(entry, [
                'description',
                'summary',
                'content',
                'encoded'
            ]);
            return {
                title,
                link,
                summary: cleanBrowserFeedSummary(summary),
                published: Number.isFinite(published) ? published : 0,
                fetchedAt,
                source: feed.name,
                category: feed.category
            };
        }).filter(Boolean)
            .sort((first, second) => second.published - first.published)
            .slice(0, 4);
    } finally {
        clearTimeout(timeout);
    }
}

function restoreBrowserFeedCache() {
    let cachedValue;
    try {
        cachedValue = localStorage.getItem(BROWSER_FEED_CACHE_KEY);
    } catch (error) {
        console.warn('Unable to read the cached browser RSS feeds.', error);
        return;
    }
    if (!cachedValue) return;

    try {
        const cache = JSON.parse(cachedValue);
        if (!cache || !Array.isArray(cache.feeds)) {
            throw new Error('Cached browser RSS data has an invalid format.');
        }
        const cachedFetchedAt = Date.parse(cache.fetchedAt || '');
        if (Number.isFinite(cachedFetchedAt)) browserFeedsUpdatedAt = cachedFetchedAt;

        cache.feeds.forEach(entry => {
            const feed = browserRssFeedsByUrl.get(entry?.url);
            if (!feed || !Array.isArray(entry.stories)) return;
            const stories = entry.stories.filter(story =>
                story &&
                typeof story.title === 'string' &&
                typeof story.link === 'string' &&
                /^https?:\/\//i.test(story.link)
            ).map(story => ({
                title: story.title,
                link: story.link,
                summary: typeof story.summary === 'string' ? story.summary : '',
                published: Number.isFinite(story.published) ? story.published : 0,
                fetchedAt: Number.isFinite(story.fetchedAt)
                    ? story.fetchedAt
                    : Number.isFinite(cachedFetchedAt) ? cachedFetchedAt : 0,
                source: feed.name,
                category: feed.category
            }));
            updateFeedStories(feed.url, stories, Date.now());
        });

        rebuildNewsStories();
        renderNewsPanel();
        if (!currentStory && newsStories.length > 0) showNextNewsStory();
    } catch (error) {
        console.warn('Unable to restore the cached browser RSS feeds.', error);
    }
}

function saveBrowserFeedCache() {
    const cache = {
        fetchedAt: browserFeedsUpdatedAt
            ? new Date(browserFeedsUpdatedAt).toISOString()
            : '',
        feeds: browserRssFeeds.map(feed => ({
            url: feed.url,
            stories: feedStories.get(feed.url) || []
        }))
    };
    try {
        localStorage.setItem(BROWSER_FEED_CACHE_KEY, JSON.stringify(cache));
    } catch (error) {
        console.warn('Unable to save the browser RSS feed cache.', error);
    }
}

async function refreshBrowserFeeds() {
    if (browserFeedRefreshInProgress || browserRssFeeds.length === 0) return;

    browserFeedRefreshInProgress = true;
    lastBrowserFeedFetchStartedAt = Date.now();
    let nextFeedIndex = 0;
    let successfulFeedCount = 0;
    const workerCount = Math.min(8, browserRssFeeds.length);
    try {
        await Promise.all(Array.from({ length: workerCount }, async () => {
            while (nextFeedIndex < browserRssFeeds.length) {
                const feed = browserRssFeeds[nextFeedIndex++];
                try {
                    const fetchedStories = await fetchBrowserFeed(feed);
                    updateFeedStories(feed.url, fetchedStories, Date.now());
                    successfulFeedCount++;
                    warnedBrowserFeedUrls.delete(feed.url);
                } catch (error) {
                    if (!warnedBrowserFeedUrls.has(feed.url)) {
                        console.warn(`Unable to fetch browser RSS feed "${feed.name}".`, error);
                        warnedBrowserFeedUrls.add(feed.url);
                    }
                }
            }
        }));

        if (successfulFeedCount > 0) browserFeedsUpdatedAt = Date.now();
        rebuildNewsStories();
        renderNewsPanel();
        saveBrowserFeedCache();
        if (!currentStory && newsStories.length > 0) showNextNewsStory();
    } finally {
        browserFeedRefreshInProgress = false;
    }
}

function renderNewsStory(story) {
    newsSource.textContent = `${story.category} · ${story.source}`;
    newsHeadline.textContent = story.title;
    newsHeadline.href = story.link;
    newsHeadline.target = '_blank';
    newsHeadline.rel = 'noopener noreferrer';
    newsSummary.textContent = story.summary;
    newsSummary.hidden = !story.summary;
    if (story.published > 0) {
        const publishedDate = new Date(story.published);
        newsPosted.dateTime = publishedDate.toISOString();
        newsPosted.textContent = `Posted ${formatLocalDateTime(publishedDate)}`;
        newsPosted.setAttribute('aria-label', newsPosted.textContent);
        newsPosted.hidden = false;
    } else {
        newsPosted.textContent = '';
        newsPosted.removeAttribute('datetime');
        newsPosted.removeAttribute('aria-label');
        newsPosted.hidden = true;
    }
    const storyElement = newsHeadline.parentElement;
    storyElement.classList.remove('headline-enter');
    void storyElement.offsetWidth;
    storyElement.classList.add('headline-enter');
    clearTimeout(newsStoryTimer);
    newsStoryTimer = setTimeout(showNextNewsStory, NEWS_STORY_INTERVAL);
}

function showNewsStatus(message) {
    newsSource.textContent = 'News sources';
    newsHeadline.removeAttribute('href');
    newsHeadline.removeAttribute('target');
    newsHeadline.removeAttribute('rel');
    newsHeadline.textContent = message;
    newsSummary.textContent = '';
    newsSummary.hidden = true;
    newsPosted.textContent = '';
    newsPosted.removeAttribute('datetime');
    newsPosted.removeAttribute('aria-label');
    newsPosted.hidden = true;

    const storyElement = newsHeadline.parentElement;
    storyElement.classList.remove('headline-enter');
    void storyElement.offsetWidth;
    storyElement.classList.add('headline-enter');
}

function showNextNewsStory() {
    if (newsStories.length === 0) return;
    if (currentStory) {
        const preservedIndex = newsStories.findIndex(story =>
            story.category === currentStory.category &&
            story.source === currentStory.source &&
            story.link === currentStory.link
        );
        const lastShownIndex = preservedIndex >= 0
            ? preservedIndex
            : Math.min(currentStoryIndex, newsStories.length - 1);
        if (lastShownIndex === newsStories.length - 1) {
            currentStory = null;
            currentStoryIndex = -1;
            showNewsStatus('Refreshing feeds…');
            refreshNewsFeeds(true);
            return;
        }
        currentStoryIndex = lastShownIndex;
    }
    currentStoryIndex = (currentStoryIndex + 1) % newsStories.length;
    currentStory = newsStories[currentStoryIndex];
    renderNewsStory(currentStory);
}

function rebuildNewsStories() {
    newsStories = [];
    window.DEFAULT_RSS_FEEDS.forEach(feed => {
        newsStories.push(...(feedStories.get(feed.url) || []));
    });
}

function renderNewsPanel() {
    const sortedStories = [...newsStories].sort((first, second) =>
        (second.fetchedAt || 0) - (first.fetchedAt || 0)
    );
    const fragment = document.createDocumentFragment();
    const scrollTop = newsPostList.scrollTop;

    sortedStories.forEach(story => {
        const article = document.createElement('article');
        article.className = 'news-post';

        const meta = document.createElement('div');
        meta.className = 'news-post-meta';
        const source = document.createElement('span');
        source.className = 'news-post-source';
        source.textContent = `${story.category} · ${story.source}`;
        meta.append(source);

        if (story.fetchedAt > 0) {
            const fetched = document.createElement('time');
            fetched.className = 'news-post-time';
            fetched.dateTime = new Date(story.fetchedAt).toISOString();
            fetched.textContent = `Fetched ${formatLocalDateTime(story.fetchedAt, true)}`;
            meta.append(fetched);
        }

        if (story.published > 0) {
            const published = document.createElement('time');
            published.className = 'news-post-time';
            published.dateTime = new Date(story.published).toISOString();
            published.textContent = `Published ${formatLocalDateTime(story.published)}`;
            meta.append(published);
        }

        const headline = document.createElement('a');
        headline.className = 'news-post-headline';
        headline.href = story.link;
        headline.target = '_blank';
        headline.rel = 'noopener noreferrer';
        headline.textContent = story.title;
        article.append(meta, headline);

        if (story.summary) {
            const summary = document.createElement('p');
            summary.className = 'news-post-summary';
            summary.textContent = story.summary;
            article.append(summary);
        }

        fragment.append(article);
    });

    if (sortedStories.length === 0) {
        const emptyMessage = document.createElement('p');
        emptyMessage.className = 'news-panel-empty';
        emptyMessage.textContent = 'No news posts are available yet.';
        fragment.append(emptyMessage);
    }

    newsPostList.replaceChildren(fragment);
    newsPostList.scrollTop = scrollTop;
    const updatedAt = Math.max(newsSnapshotUpdatedAt, browserFeedsUpdatedAt);
    const updatedText = updatedAt
        ? ` · Updated ${formatLocalDateTime(updatedAt)}`
        : '';
    newsPanelStatus.textContent =
        `${sortedStories.length} ${sortedStories.length === 1 ? 'post' : 'posts'}${updatedText}`;
}

function mergeFeedStories(existingStories, fetchedStories) {
    const mergedStories = new Map();
    [...fetchedStories, ...existingStories].forEach(story => {
        const existingStory = mergedStories.get(story.link);
        if (!existingStory || (story.fetchedAt || 0) > (existingStory.fetchedAt || 0)) {
            mergedStories.set(story.link, story);
        }
    });
    return [...mergedStories.values()]
        .sort((first, second) =>
            (second.fetchedAt || 0) - (first.fetchedAt || 0)
        )
        .slice(0, 4);
}

function updateFeedStories(url, fetchedStories, refreshedAt) {
    const existingStories = feedStories.get(url) || [];
    if (fetchedStories.length === 0) {
        if (existingStories.length === 0) return;

        const emptySince = emptyFeedSince.get(url) ?? refreshedAt;
        if (refreshedAt - emptySince >= RSS_EMPTY_FEED_RETENTION) {
            feedStories.delete(url);
            emptyFeedSince.delete(url);
        } else {
            emptyFeedSince.set(url, emptySince);
        }
        return;
    }

    emptyFeedSince.delete(url);
    feedStories.set(url, mergeFeedStories(existingStories, fetchedStories));
}

async function refreshNewsFeeds(showSummary = false) {
    if (newsRefreshInProgress) {
        newsRefreshQueued = true;
        newsRefreshQueuedWithSummary = newsRefreshQueuedWithSummary || showSummary;
        return;
    }

    newsRefreshInProgress = true;
    lastSnapshotFetchStartedAt = Date.now();

    try {
        let snapshot;
        try {
            snapshot = await fetchFeedSnapshot();
        } catch (error) {
            console.error('Unable to load the RSS feed snapshot.', error);
            showNewsStatus(newsStories.length > 0
                ? 'Feed refresh unavailable; retrying shortly.'
                : 'Headlines could not be loaded. Check your connection and try again shortly.');
            newsStoryTimer = setTimeout(() => {
                if (newsStories.length > 0) {
                    currentStory = null;
                    currentStoryIndex = -1;
                    showNextNewsStory();
                } else {
                    refreshNewsFeeds();
                }
            }, showSummary ? NEWS_REFRESH_SUMMARY_INTERVAL : RSS_SNAPSHOT_RETRY_INTERVAL);
            return;
        }

        updateSnapshotUpdatedTime(snapshot);
        const refreshedAt = Date.now();
        const newPostUrls = new Set();
        const refreshedUrls = new Set();
        const resultsByUrl = new Map(snapshot.feeds
            .filter(result => result && typeof result.url === 'string')
            .map(result => [result.url, result]));
        window.DEFAULT_RSS_FEEDS.forEach(feed => {
            const result = resultsByUrl.get(feed.url);
            if (!result) {
                console.warn(`Feed snapshot is missing "${feed.name}".`);
                return;
            }
            if (result.error) {
                console.warn(`Unable to refresh RSS feed "${feed.name}": ${result.error}`);
                return;
            }
            if (!Array.isArray(result.stories)) {
                console.warn(`RSS feed snapshot for "${feed.name}" has no stories list.`);
                return;
            }

            const feedFetchedAt = Date.parse(result.fetchedAt || snapshot.generatedAt || '');
            const fetchedAt = Number.isFinite(feedFetchedAt) ? feedFetchedAt : 0;
            const fetchedStories = result.stories.filter(story =>
                story &&
                typeof story.title === 'string' &&
                typeof story.link === 'string' &&
                /^https?:\/\//i.test(story.link)
            ).map(story => ({
                title: story.title,
                link: story.link,
                summary: typeof story.summary === 'string' ? story.summary : '',
                published: Number.isFinite(story.published) ? story.published : 0,
                fetchedAt,
                source: feed.name,
                category: feed.category
            }));
            refreshedUrls.add(feed.url);
            const existingLinks = new Set(
                (feedStories.get(feed.url) || []).map(story => story.link)
            );
            if (fetchedStories.some(story => !existingLinks.has(story.link))) {
                newPostUrls.add(feed.url);
            }
            updateFeedStories(feed.url, fetchedStories, refreshedAt);
        });
        rebuildNewsStories();
        renderNewsPanel();

        if (showSummary) {
            const count = newPostUrls.size;
            showNewsStatus(
                `${count} feed URL${count === 1 ? '' : 's'} returned new posts; ` +
                `${refreshedUrls.size} of ${window.DEFAULT_RSS_FEEDS.length} feeds refreshed.`
            );
            newsStoryTimer = setTimeout(() => {
                if (newsStories.length > 0) {
                    showNextNewsStory();
                    return;
                }
                showNewsStatus('Headlines could not be loaded. Check your connection and try again later.');
            }, NEWS_REFRESH_SUMMARY_INTERVAL);
            return;
        }

        if (newsStories.length === 0 && !currentStory) {
            showNewsStatus('Headlines could not be loaded. Check your connection and try again later.');
            newsStoryTimer = setTimeout(() => refreshNewsFeeds(), RSS_SNAPSHOT_RETRY_INTERVAL);
            return;
        }

        if (newsStories.length > 0 && !currentStory) showNextNewsStory();
    } finally {
        newsRefreshInProgress = false;
        if (newsRefreshQueued) {
            const queuedShowSummary = newsRefreshQueuedWithSummary;
            newsRefreshQueued = false;
            newsRefreshQueuedWithSummary = false;
            setTimeout(() => refreshNewsFeeds(queuedShowSummary), 0);
        }
    }
}

restoreBrowserFeedCache();
refreshNewsFeeds();
refreshBrowserFeeds();
setInterval(() => {
    if (!document.hidden) refreshNewsFeeds();
}, RSS_SNAPSHOT_POLL_INTERVAL);
setInterval(refreshBrowserFeeds, BROWSER_FEED_POLL_INTERVAL);

function refreshSnapshotWhenVisible() {
    if (document.hidden) return;
    if (Date.now() - lastSnapshotFetchStartedAt >= RSS_SNAPSHOT_FOCUS_REFRESH_INTERVAL) {
        refreshNewsFeeds();
    }
    if (Date.now() - lastBrowserFeedFetchStartedAt >= BROWSER_FEED_POLL_INTERVAL) {
        refreshBrowserFeeds();
    }
}

document.addEventListener('visibilitychange', refreshSnapshotWhenVisible);
window.addEventListener('focus', refreshSnapshotWhenVisible);
