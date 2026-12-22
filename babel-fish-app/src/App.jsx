import React, { useState, useEffect, useRef } from 'react';
import { BrowserRouter, Routes, Route, Link, useLocation } from 'react-router-dom';
import {
  validateUserQuery,
  validateLanguage,
  RateLimiter,
  enforceHTTPS,
  validateAPIResponse,
  sanitizeAPIPayload
} from './utils/security';
import FeedbackButton from './components/FeedbackButton';
import FeedbackModal from './components/FeedbackModal';
import LiveTestScenarios from './components/LiveTestScenarios';
import { submitFeedback } from './services/feedback';
import { initialPhrases } from './utils/initialPhrases';
import { UI_TRANSLATIONS } from './utils/uiTranslations';


// Define a custom order for staff categories
const STAFF_CATEGORY_ORDER = [
  'General Enquiries',
  'Transactional',
  'Digital Services',
];

// Define a custom order for customer categories
const CUSTOMER_CATEGORY_ORDER = [
  'General Assistance',
  'Transactional',
  'Library Layout',
  'Language & Community Resources',
  'Digital Services',
];

// Sort published phrases by custom category order, then by English phrase for consistent display.
// Unpublished phrases stay in initialPhrases but are never rendered.
const PHRASES = initialPhrases.filter(phrase => phrase.published === true).sort((a, b) => {
  if (a.type === 'staff' && b.type === 'staff') {
    const aIndex = STAFF_CATEGORY_ORDER.indexOf(a.category);
    const bIndex = STAFF_CATEGORY_ORDER.indexOf(b.category);
    if (aIndex !== -1 && bIndex !== -1) {
      if (aIndex !== bIndex) return aIndex - bIndex;
    }
  } else if (a.type === 'customer' && b.type === 'customer') { // Apply custom order for customer section
    const aIndex = CUSTOMER_CATEGORY_ORDER.indexOf(a.category);
    const bIndex = CUSTOMER_CATEGORY_ORDER.indexOf(b.category);
    if (aIndex !== -1 && bIndex !== -1) {
      if (aIndex !== bIndex) return aIndex - bIndex;
    }
  }
  // Default sort by category name, then by English phrase
  const categoryCompare = a.category.localeCompare(b.category);
  if (categoryCompare !== 0) return categoryCompare;
  return a.english.localeCompare(b.english);
});

// Mapping of display names to BCP-47 language codes for SpeechSynthesisUtterance
const LANGUAGE_CODES = {
  'Mandarin': { code: 'zh-CN', nativeName: '普通话' },
  'Cantonese': { code: 'zh-HK', nativeName: '廣東話' },
  'Nepali': { code: 'ne-NP', nativeName: 'नेपाली' },
  'Greek': { code: 'el-GR', nativeName: 'Ελληνικά' },
  'Arabic': { code: 'ar-SA', nativeName: 'العربية' },
  'Macedonian': { code: 'mk-MK', nativeName: 'Македонски' },
  'Spanish': { code: 'es-ES', nativeName: 'Español' },
  'Italian': { code: 'it-IT', nativeName: 'Italiano' },
  'Indonesian': { code: 'id-ID', nativeName: 'Bahasa Indonesia' },
  'English': { code: 'en-US', nativeName: 'English' }, // Added English for consistent lookup
};

// v1 release scope: only these languages appear anywhere in the UI
const ENABLED_LANGUAGE_CODES = ['en-US', 'zh-CN', 'zh-HK', 'ne-NP', 'el-GR', 'ar-SA', 'mk-MK', 'es-ES', 'it-IT', 'id-ID'];
const ENABLED_LANGUAGES = Object.keys(LANGUAGE_CODES).filter(langName => ENABLED_LANGUAGE_CODES.includes(LANGUAGE_CODES[langName].code));

// Features held back from v1. Each stays dormant until its content is ready.
const LANGUAGE_CHOICE_POPUP_ENABLED = ENABLED_LANGUAGE_CODES.includes('zh-HK'); // Mandarin/Cantonese chooser needs Cantonese
const AI_SUGGESTIONS_ENABLED = false; // Gemini is deferred
const TEST_SCENARIOS_ENABLED = false; // Scenarios reference languages and phrases outside v1

// Recorded audio clip for a phrase in a given language, served from public/audio
const audioUrl = (phraseId, langCode) => `${import.meta.env.BASE_URL}audio/${phraseId}_${langCode}.mp3`;

// Per-language helpers. A phrase is shown in a language only when it has a translation for it.
const RTL_LANGUAGE_CODES = ['ar-SA'];
const textDir = (langCode) => (RTL_LANGUAGE_CODES.includes(langCode) ? 'rtl' : 'ltr');
const hasTranslation = (phrase, langCode) => Boolean(phrase.translations?.[langCode]);
const englishFor = (phrase, langCode) => phrase.englishByLang?.[langCode] || phrase.english;
const uiText = (langCode, key, fallback) => UI_TRANSLATIONS[langCode]?.[key] || fallback;

// Custom brand colours (approximated from the Georges River Council website)
const brandColors = {
  primaryTeal: '#00A99D',
  darkTeal: '#007A70',
  lightTealBackground: '#E0F2F1',
  accentRed: '#EB001B',
  lightRedBackground: '#FDE0DF',
  darkGreyText: '#333333',
  mediumGrey: '#6B7280',
  lightGreyBackground: '#F9FAFB',
  filterButtonActiveBlue: '#4285F4',
  filterButtonInactiveBg: '#F1F3F4',
  filterButtonInactiveText: '#3C4043',
  filterButtonHoverBg: '#E8EAED',
};

// Standard Google Maps directions URL for QR code linking
// Google Maps interface language for each app language code
const MAPS_LANGUAGE = { 'zh-CN': 'zh-CN', 'zh-HK': 'zh-HK', 'ne-NP': 'ne', 'el-GR': 'el', 'ar-SA': 'ar', 'mk-MK': 'mk', 'es-ES': 'es', 'it-IT': 'it', 'id-ID': 'id', 'en-US': 'en' };
const centrelinkMapsUrlFor = (langCode) => `https://www.google.com/maps/dir/?api=1&origin=12-16%20MacMahon%20St,%20Hurstville%20NSW%202220,%20Australia&destination=125%20Forest%20Rd,%20Hurstville%20NSW%202220,%20Australia&travelmode=driving&hl=${MAPS_LANGUAGE[langCode] || 'en'}`;

// QR Code API URL (using a free public service) - Increased size to 200x200
// This QR code will still link to the standard Google Maps directions URL, which is good for mobile devices.
const qrCodeImageUrlFor = (langCode) => `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(centrelinkMapsUrlFor(langCode))}`;






// Main Babel Fish App Component
function MainApp() {
  const phrases = PHRASES;
  const [currentMode, setCurrentMode] = useState('staff'); // 'staff' or 'customer'
  const [customerLanguage, setCustomerLanguage] = useState('Mandarin'); // Default customer language
  const [staffLanguage, setStaffLanguage] = useState('Mandarin'); // Changed default from 'English' to 'Mandarin'
  const [userId] = useState(() => crypto.randomUUID()); // Per-session identifier for rate limiting
  const [staffQuery, setStaffQuery] = useState(''); // State for staff's dynamic query
  const [suggestedPhrases, setSuggestedPhrases] = useState([]); // State for LLM suggested phrases
  const [isSuggesting, setIsSuggesting] = useState(false);
  const [showQrPopup, setShowQrPopup] = useState(false); // State to control QR code pop-up visibility

  // Escape closes the Centrelink directions pop-up
  useEffect(() => {
    if (!showQrPopup) return undefined;
    const onKeyDown = (e) => { if (e.key === 'Escape') setShowQrPopup(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQrPopup]);
  const [showLanguageChoicePopup, setShowLanguageChoicePopup] = useState(false); // New state for language choice popup
  const [showFeedbackModal, setShowFeedbackModal] = useState(false); // State for feedback modal

  // Security: Initialize rate limiter
  const rateLimiter = useRef(new RateLimiter(
    parseInt(import.meta.env.VITE_MAX_REQUESTS_PER_MINUTE) || 60,
    60000
  ));
  
  // Security: Enforce HTTPS in production
  useEffect(() => {
    if (import.meta.env.VITE_ENABLE_HTTPS_ENFORCEMENT === 'true') {
      enforceHTTPS();
    }
  }, []);

  // Audio: find which recorded clips exist so missing ones get no play button
  const [availableClips, setAvailableClips] = useState(() => new Set());
  const audioRef = useRef(null);
  const checkedClipLanguages = useRef(new Set());
  const staffLangCode = LANGUAGE_CODES[staffLanguage].code;
  const customerLangCode = LANGUAGE_CODES[customerLanguage].code;
  useEffect(() => {
    // Staff mode plays the staff language and the Mandarin/Cantonese chooser; customer mode plays English
    const needed = ['en-US', staffLangCode, 'zh-CN', 'zh-HK'].filter(code => !checkedClipLanguages.current.has(code));
    if (needed.length === 0) return;
    needed.forEach(code => checkedClipLanguages.current.add(code));
    const urls = PHRASES.flatMap(phrase => needed.filter(code => hasTranslation(phrase, code)).map(code => audioUrl(phrase.id, code)));
    Promise.all(urls.map(url =>
      fetch(url, { method: 'HEAD' })
        .then(res => (res.ok && (res.headers.get('content-type') || '').startsWith('audio/') ? url : null))
        .catch(() => null)
    )).then(found => {
      setAvailableClips(prev => new Set([...prev, ...found.filter(Boolean)]));
    });
  }, [staffLangCode]);

  const playClip = (url) => {
    if (audioRef.current) audioRef.current.pause();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.play().catch(err => console.warn('Audio playback failed:', err));
  };

  // Play the recorded clip for a phrase when there is one, otherwise fall back to the browser's voice
  const playPhrase = (phrase, langCode) => {
    const url = audioUrl(phrase.id, langCode);
    if (availableClips.has(url)) playClip(url);
    else speakPhrase(phrase.translations?.[langCode] || phrase.english, langCode);
  };


  // Define Staff Subcategory Map for display names to actual category names
  const STAFF_SUBCATEGORY_DISPLAY_MAP = {
    'General Assistance': 'General Enquiries',
    'Transactional': 'Transactional',
    'Digital Services': 'Digital Services',
  };
  const [staffSubcategoryFilter, setStaffSubcategoryFilter] = useState('All'); // State for staff category filter

  // Define Customer Subcategory Map for display names to actual category names
  const CUSTOMER_SUBCATEGORY_DISPLAY_MAP = {
    'General Assistance': 'General Assistance',
    'Transactional': 'Transactional',
    'Library Layout': 'Library Layout',
    'Digital Services': 'Digital Services',
    'Language & Community Resources': 'Language & Community Resources',
  };
  const [customerSubcategoryFilter, setCustomerSubcategoryFilter] = useState('All'); // State for customer category filter

  // Switching between For Staff and For Customers keeps the language and category.
  // Categories match by their button name; one that only exists in the other mode falls back to All.
  // English is staff-only, so a customer view opened from English keeps its last language,
  // and coming back to staff keeps English unless the customer language was changed meanwhile.
  const customerLanguageWhenLeftEnglish = useRef(null);
  const switchMode = (mode) => {
    if (mode === currentMode) return;
    const keyFor = (map, category) => Object.keys(map).find(key => map[key] === category);
    if (mode === 'customer') {
      if (staffLanguage === 'English') customerLanguageWhenLeftEnglish.current = customerLanguage;
      else { setCustomerLanguage(staffLanguage); customerLanguageWhenLeftEnglish.current = null; }
      const key = keyFor(STAFF_SUBCATEGORY_DISPLAY_MAP, staffSubcategoryFilter);
      setCustomerSubcategoryFilter(key && CUSTOMER_SUBCATEGORY_DISPLAY_MAP[key] ? CUSTOMER_SUBCATEGORY_DISPLAY_MAP[key] : 'All');
    } else {
      if (customerLanguageWhenLeftEnglish.current !== customerLanguage) setStaffLanguage(customerLanguage);
      customerLanguageWhenLeftEnglish.current = null;
      const key = keyFor(CUSTOMER_SUBCATEGORY_DISPLAY_MAP, customerSubcategoryFilter);
      setStaffSubcategoryFilter(key && STAFF_SUBCATEGORY_DISPLAY_MAP[key] ? STAFF_SUBCATEGORY_DISPLAY_MAP[key] : 'All');
    }
    setCurrentMode(mode);
  };

  // Only offer category filters that have published phrases
  const visibleStaffSubcategories = Object.entries(STAFF_SUBCATEGORY_DISPLAY_MAP)
    .filter(([, category]) => phrases.some(p => p.type === 'staff' && p.category === category));
  const visibleCustomerSubcategories = Object.entries(CUSTOMER_SUBCATEGORY_DISPLAY_MAP)
    .filter(([, category]) => phrases.some(p => p.type === 'customer' && p.category === category));


  // Function to call Gemini API for phrase suggestions
  const fetchSuggestedPhrases = async () => {
    if (!staffQuery.trim()) return; // Don't fetch if query is empty

    // Security: Validate and sanitize user input
    const validation = validateUserQuery(staffQuery);
    if (!validation.isValid) {
      console.error('Invalid user query:', validation.error);
      setSuggestedPhrases([{ english: 'Invalid input. Please try again.', chinese: '' }]);
      return;
    }

    // Security: Rate limiting
    const userIdentifier = userId || 'anonymous';
    if (!rateLimiter.current.isAllowed(userIdentifier)) {
      setSuggestedPhrases([{ english: 'Rate limit exceeded. Please wait before trying again.', chinese: '' }]);
      return;
    }

    setIsSuggesting(true);
    setSuggestedPhrases([]); // Clear previous suggestions

    try {
      let chatHistory = [];
      const sanitizedQuery = validation.sanitizedQuery;
      const prompt = `Given the scenario: "${sanitizedQuery}", what are some common library phrases a librarian might need to say? Provide up to 3 English phrases and their Simplified Chinese translations. Format the output as a JSON array of objects, where each object has "english" and "chinese" properties. Example: [{"english": "Hello", "chinese": "你好"}, {"chinese": "再见"}]`;
      chatHistory.push({ role: "user", parts: [{ text: prompt }] });

      const payload = {
        contents: chatHistory,
        generationConfig: {
          responseMimeType: "application/json",
          responseSchema: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                "english": { "type": "STRING" },
                "chinese": { "type": "STRING" }
              },
              "propertyOrdering": ["english", "chinese"]
            }
          }
        }
      };

      // Security: Sanitize API payload
      const sanitizedPayload = sanitizeAPIPayload(payload);

      const apiKey = import.meta.env.VITE_GEMINI_API_KEY || ""; // Get API key from environment variables
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;

      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sanitizedPayload)
      });

      const result = await response.json();
      
      // Security: Validate API response
      if (!validateAPIResponse(result)) {
        console.error("Invalid API response detected");
        setSuggestedPhrases([{ english: "Error processing response. Please try again.", chinese: "" }]);
        return;
      }
      
      if (result.candidates && result.candidates.length > 0 &&
          result.candidates[0].content && result.candidates[0].content.parts &&
          result.candidates[0].content.parts.length > 0) {
        const jsonText = result.candidates[0].content.parts[0].text;
        try {
          const parsedSuggestions = JSON.parse(jsonText);
          setSuggestedPhrases(parsedSuggestions);
        } catch (parseError) {
          console.error("Error parsing LLM response JSON:", parseError, "Raw response:", jsonText);
          // Fallback if JSON parsing fails (e.g., LLM returns malformed JSON)
          setSuggestedPhrases([{ english: "Could not parse suggestion. Try rephrasing your query.", chinese: "" }]);
        }
      } else {
        console.warn("LLM response did not contain expected content:", result);
        setSuggestedPhrases([{ english: "No suggestions found.", chinese: "" }]);
      }
    } catch (error) {
      console.error("Error fetching suggested phrases from Gemini API:", error);
      setSuggestedPhrases([{ english: "Error fetching suggestions.", chinese: "" }]);
    } finally {
      setIsSuggesting(false);
    }
  };


  // Filter phrases based on currentMode and staffSubcategoryFilter/customerSubcategoryFilter
  const filteredPhrases = phrases.filter(phrase => {
    if (phrase.type !== currentMode) {
      return false;
    }
    if (!hasTranslation(phrase, currentMode === 'staff' ? staffLangCode : customerLangCode)) {
      return false;
    }
    if (currentMode === 'staff') {
      // Exclude "I speak..." phrases from here, they are handled by the popup
      if (LANGUAGE_CHOICE_POPUP_ENABLED && (phrase.english === 'I speak Mandarin.' || phrase.english === 'I speak Cantonese.')) {
        return false;
      }
      if (staffSubcategoryFilter === 'All') {
        return true;
      }
      return phrase.category === staffSubcategoryFilter;
    } else if (currentMode === 'customer') {
      if (customerSubcategoryFilter === 'All') {
        return true;
      }
      // Use the actual category name for filtering customer phrases
      return phrase.category === customerSubcategoryFilter;
    }
    return true;
  });

  // Group filtered phrases by category
  const groupedPhrases = filteredPhrases.reduce((acc, phrase) => {
    if (!acc[phrase.category]) {
      acc[phrase.category] = [];
    }
    // Logic to insert "Do you prefer..." phrase
    if (LANGUAGE_CHOICE_POPUP_ENABLED && currentMode === 'staff' && phrase.english === 'Do you prefer to speak Mandarin or Cantonese?') { // Corrected English match
        // Ensure this phrase is only added once per category if it exists
        if (!acc[phrase.category].some(p => p.english === 'Do you prefer to speak Mandarin or Cantonese?')) { // Corrected English match
            acc[phrase.category].push(phrase);
        }
    } else {
        acc[phrase.category].push(phrase);
    }
    return acc;
  }, {});


  // Function to speak phrase using browser's SpeechSynthesisUtterance
  const speakPhrase = (text, langCode) => {
    if ('speechSynthesis' in window) {
      if (audioRef.current) audioRef.current.pause(); // Stop any clip so the two never overlap
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = langCode; // Set language dynamically
      utterance.rate = 0.9; // Slightly slower for better clarity
      window.speechSynthesis.speak(utterance);
    } else {
      console.warn("Speech Synthesis not supported in this browser.");
      // In a real app, you might show a fallback message to the user
    }
  };

  // Speaker icon SVG
  const speakerIcon = (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7" aria-hidden="true">
      <path d="M13.5 4.06c0-1.336-1.616-2.005-2.56-1.06l-4.5 4.5H4.5A2.25 2.25 0 0 0 2.25 9v6a2.25 2.25 0 0 0 2.25 2.25h2.44l4.5 4.5c.944.945 2.56.276 2.56-1.06V4.06ZM18.04 14.94a6.5 6.5 0 0 0 0-5.88l1.776-1.776a8.25 8.25 0 1 1 0 9.432l-1.776-1.776Z" />
    </svg>
  );

  // Get sorted category keys based on the current mode
  const sortedCategoryKeys = Object.keys(groupedPhrases).sort((a, b) => {
    if (currentMode === 'staff') {
      return STAFF_CATEGORY_ORDER.indexOf(a) - STAFF_CATEGORY_ORDER.indexOf(b);
    } else if (currentMode === 'customer') {
      return CUSTOMER_CATEGORY_ORDER.indexOf(a) - CUSTOMER_CATEGORY_ORDER.indexOf(b);
    }
    return a.localeCompare(b); // Default alphabetical sort if no custom order
  });

  return (
    <div className="min-h-screen">
      <style>
        {`
        @import url('https://fonts.googleapis.com/css2?family=Work+Sans:wght@400;500;600;700&display=swap');
        body { font-family: 'Work Sans', sans-serif; margin: 0; background: #F2F5F5; }
        .app-header { background: #007A70; color: white; }
        .mode-switch { display: flex; gap: 4px; padding: 4px; background: #E1E8E7; border-radius: 9999px; max-width: 480px; margin: 0 auto; }
        .mode-switch button { flex: 1; min-height: 52px; border: none; border-radius: 9999px; background: transparent; color: #1F2937; font-weight: 700; line-height: 1.2; padding: 0.4rem 0.75rem; transition: background-color 0.15s, color 0.15s; }
        .mode-switch button:hover { background: rgba(255,255,255,0.7); }
        .mode-switch .mode-on-staff, .mode-switch .mode-on-staff:hover { background: #007A70; color: white; }
        .mode-switch .mode-on-customer, .mode-switch .mode-on-customer:hover { background: #B91C1C; color: white; }
        .mode-switch small { display: block; font-size: 0.75rem; font-weight: 500; opacity: 0.9; }
        .chip-row { display: flex; gap: 0.5rem; overflow-x: auto; padding: 2px 2px 6px; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
        .chip-row::-webkit-scrollbar { display: none; }
        @media (min-width: 768px) { .chip-row { flex-wrap: wrap; overflow-x: visible; } }
        .chip { flex: none; min-height: 44px; padding: 0 1rem; border-radius: 9999px; border: 1px solid #C9D4D2; background: white; color: #1F2937; font-size: 0.95rem; font-weight: 500; white-space: nowrap; transition: background-color 0.15s, border-color 0.15s; }
        .chip:hover { border-color: #007A70; }
        .chip-on-staff, .chip-on-staff:hover { background: #007A70; border-color: #007A70; color: white; }
        .chip-on-customer, .chip-on-customer:hover { background: #B91C1C; border-color: #B91C1C; color: white; }
        .chip-small { min-height: 40px; font-size: 0.875rem; }
        .phrase-list-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.75rem; list-style: none; padding: 0; margin: 0; }
        @media (min-width: 768px) { .phrase-list-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
        .phrase-card { background: white; border: 1px solid #DCE5E4; border-radius: 14px; padding: 1rem 1rem 1rem 1.25rem; display: flex; flex-direction: row; align-items: center; gap: 1rem; min-height: 88px; }
        .phrase-main { font-size: 1.375rem; line-height: 1.35; font-weight: 600; color: #111827; }
        @media (min-width: 768px) { .phrase-main { font-size: 1.5rem; } }
        .phrase-main:lang(ar), .phrase-main:lang(ne) { font-size: 1.5rem; line-height: 1.6; }
        @media (min-width: 768px) { .phrase-main:lang(ar), .phrase-main:lang(ne) { font-size: 1.625rem; } }
        .phrase-sub { font-size: 0.95rem; line-height: 1.4; font-weight: 500; color: #4B5563; }
        .play-btn { flex: none; width: 56px; height: 56px; border-radius: 9999px; border: none; display: flex; align-items: center; justify-content: center; color: white; box-shadow: 0 2px 6px rgba(0,0,0,0.18); transition: transform 0.1s; }
        .play-btn:active { transform: scale(0.94); }
        .play-btn:focus-visible, .chip:focus-visible, .mode-switch button:focus-visible { outline: 3px solid #F59E0B; outline-offset: 2px; }
        .category-section { margin-bottom: 2rem; }
        .popup-overlay { position: fixed; inset: 0; background-color: rgba(0, 0, 0, 0.7); display: flex; justify-content: center; align-items: center; z-index: 1000; padding: 1rem; }
        .popup-content { background-color: white; padding: 2rem; border-radius: 1rem; box-shadow: 0 8px 16px rgba(0, 0, 0, 0.3); text-align: center; position: relative; max-width: 90vw; max-height: 90vh; overflow-y: auto; display: flex; flex-direction: column; }
        .popup-close { position: absolute; top: 0.5rem; right: 0.5rem; background: none; border: none; font-size: 1.75rem; cursor: pointer; color: #333333; width: 44px; height: 44px; line-height: 1; }
        @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
        `}
      </style>

      <header className="app-header">
        <div className="max-w-5xl mx-auto flex items-center gap-4 px-4 md:px-6 py-3">
          <img
            src={`${import.meta.env.BASE_URL}grc-logo-white.png`} // White Georges River Council logo for teal backgrounds (Brand Guidelines 2022, p. 11), served with the app
            alt="Georges River Council"
            className="h-11 md:h-14 w-auto object-contain"
          />
          <span className="h-10 w-px bg-white opacity-40" aria-hidden="true"></span>
          <h1 className="leading-tight">
            <span className="block text-xl md:text-2xl font-bold">Babel Fish</span>
            <span className="block text-sm md:text-base font-medium opacity-90">Georges River Libraries</span>
          </h1>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 md:px-6 pt-4 pb-24">
        {/* Navigation */}
        {TEST_SCENARIOS_ENABLED && (
        <div className="flex justify-center gap-4 mb-4">
          <Link
            to="/"
            className="px-4 py-2 rounded-full text-sm font-medium bg-teal-100 text-teal-700 hover:bg-teal-200 transition-all"
          >
            Home
          </Link>
          <Link
            to="/live-test-scenarios"
            className="px-4 py-2 rounded-full text-sm font-medium bg-teal-100 text-teal-700 hover:bg-teal-200 transition-all"
          >
            Test Scenarios
          </Link>
        </div>
        )}

        {/* Mode Toggle */}
        <div className="mode-switch mb-4" role="group" aria-label="Phrases for">
          <button
            onClick={() => switchMode('staff')}
            className={currentMode === 'staff' ? 'mode-on-staff' : ''}
            aria-pressed={currentMode === 'staff'}
          >
            For Staff
            {(currentMode === 'staff' ? staffLangCode : customerLangCode) !== 'en-US' && (
            <small>{uiText(currentMode === 'staff' ? staffLangCode : customerLangCode, 'ui_for_staff', 'For Staff')}</small>
            )}
          </button>
          <button
            onClick={() => switchMode('customer')}
            className={currentMode === 'customer' ? 'mode-on-customer' : ''}
            aria-pressed={currentMode === 'customer'}
          >
            For Customers
            {(currentMode === 'staff' ? staffLangCode : customerLangCode) !== 'en-US' && (
            <small>{uiText(currentMode === 'staff' ? staffLangCode : customerLangCode, 'ui_for_customers', 'For Customers')}</small>
            )}
          </button>
        </div>

        {/* Staff Section UI */}
        {currentMode === 'staff' && (
          <>
            {/* Language Selection Buttons */}
            <div className="chip-row mb-2">
              {ENABLED_LANGUAGES.map((langName) => (
                <button
                  key={langName}
                  onClick={() => setStaffLanguage(langName)}
                  className={`chip ${staffLanguage === langName ? 'chip-on-staff' : ''}`}
                  aria-pressed={staffLanguage === langName}
                >
                  {langName}
                </button>
              ))}
              {/* Link to Suggested Phrases */}
              {AI_SUGGESTIONS_ENABLED && (
              <a
                href="#suggested-phrases-section"
                className="px-4 py-2 rounded-full text-sm font-medium transition-all duration-200 ease-in-out mt-2 bg-gray-100 text-gray-700 hover:bg-teal-100 hover:text-teal-600"
              >
                Suggested Phrases (AI)
              </a>
              )}
            </div>

            {/* Category Filter Buttons */}
            {visibleStaffSubcategories.length > 1 && (
            <div className="chip-row mb-6">
              <button
                onClick={() => setStaffSubcategoryFilter('All')}
                className={`chip chip-small ${staffSubcategoryFilter === 'All' ? 'chip-on-staff' : ''}`}
              >
                All
              </button>
              {visibleStaffSubcategories.map(([displayKey, actualCategoryName]) => (
                <button
                  key={actualCategoryName}
                  onClick={() => setStaffSubcategoryFilter(actualCategoryName)}
                  className={`chip chip-small ${staffSubcategoryFilter === actualCategoryName ? 'chip-on-staff' : ''}`}
                >
                  {displayKey}
                </button>
              ))}
            </div>
            )}
          </>
        )}

        {/* Language Selection for Customer Section */}
        {currentMode === 'customer' && (
          <>
            <div className="chip-row mb-2">
              {ENABLED_LANGUAGES.filter(langName => langName !== 'English').map((langName) => ( // Filter out English if present
                <button
                  key={langName}
                  onClick={() => setCustomerLanguage(langName)}
                  className={`chip ${customerLanguage === langName ? 'chip-on-customer' : ''}`}
                  aria-pressed={customerLanguage === langName}
                >
                  {`${LANGUAGE_CODES[langName].nativeName} (${langName})`}
                </button>
              ))}
            </div>
            {/* Customer Category Filter Buttons */}
            {visibleCustomerSubcategories.length > 1 && (
            <div className="chip-row mb-6">
              <button
                onClick={() => setCustomerSubcategoryFilter('All')}
                className={`chip chip-small ${customerSubcategoryFilter === 'All' ? 'chip-on-customer' : ''}`}
              >
                All
              </button>
              {visibleCustomerSubcategories.map(([displayKey, actualCategoryName]) => (
                <button
                  key={actualCategoryName}
                  onClick={() => setCustomerSubcategoryFilter(actualCategoryName)}
                  className={`chip chip-small ${customerSubcategoryFilter === actualCategoryName ? 'chip-on-customer' : ''}`}
                >
                  {displayKey}
                </button>
              ))}
            </div>
            )}
          </>
        )}

        {/* Phrase List Display */}
        {Object.keys(groupedPhrases).length === 0 && (
          <div className="text-center text-lg py-10" style={{ color: brandColors.mediumGrey }}>
            {currentMode === 'customer' ? 'No customer phrases available yet.' : 'No phrases found.'}
          </div>
        )}

        {/* Sorted Categories for Current Mode */}
        {sortedCategoryKeys.map((category) => (
          <div key={category} className="mb-8 category-section">
            <h2 className="text-lg md:text-xl font-bold mb-3" style={{ color: brandColors.darkTeal }}>
              {category}
            </h2>
            <ul className="phrase-list-grid">
              {/* Custom rendering for "Do you prefer to speak Mandarin or Cantonese?" */}
              {LANGUAGE_CHOICE_POPUP_ENABLED && currentMode === 'staff' && category === 'General Enquiries' && (staffLanguage === 'Mandarin' || staffLanguage === 'Cantonese') && ( // Condition for visibility
                <>
                  {phrases.find(p => p.english === 'Do you prefer to speak Mandarin or Cantonese?' && p.type === 'staff') && (
                    <li
                      key="Do you prefer to speak Mandarin or Cantonese?"
                      className="phrase-card cursor-pointer"
                      onClick={() => setShowLanguageChoicePopup(true)} // Click to open popup
                    >
                      <div className="flex-1 min-w-0 text-left">
                        <p className="phrase-sub mb-1">
                          {staffLanguage === 'Cantonese'
                            ? "Do you prefer to speak Cantonese or Mandarin?"
                            : "Do you prefer to speak Mandarin or Cantonese?"}
                        </p>
                        <p className="phrase-main" lang={staffLangCode}>
                          {phrases.find(p => p.english === 'Do you prefer to speak Mandarin or Cantonese?').translations?.[staffLangCode] || 'Do you prefer to speak Mandarin or Cantonese?'}
                        </p>
                        <span className="block mt-2 text-sm font-semibold" style={{ color: brandColors.darkTeal }}>
                          Tap for options ({uiText(staffLangCode, 'ui_click_for_options', 'Click for options')})
                        </span>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          playPhrase(phrases.find(p => p.english === 'Do you prefer to speak Mandarin or Cantonese?'), staffLangCode);
                        }}
                        className="play-btn"
                        style={{ backgroundColor: brandColors.darkTeal }}
                        title="Play audio"
                      >
                        {speakerIcon}
                      </button>
                    </li>
                  )}
                </>
              )}

              {/* Render all other phrases filtered by category and NOT "I speak..." or "Do you prefer..." */}
              {groupedPhrases[category]
                .filter(phrase => !(LANGUAGE_CHOICE_POPUP_ENABLED && (phrase.english === 'Do you prefer to speak Mandarin or Cantonese?' || phrase.english === 'I speak Mandarin.' || phrase.english === 'I speak Cantonese.')))
                .map((phrase) => {
                  const clipUrl = audioUrl(phrase.id, currentMode === 'staff' ? staffLangCode : 'en-US');
                  const cardLangCode = currentMode === 'staff' ? staffLangCode : customerLangCode;
                  const cardEnglish = englishFor(phrase, cardLangCode);
                  // The English clip says the default English, so a customer card whose English names their language uses the device voice
                  const clipMatches = currentMode === 'staff' || cardEnglish === phrase.english;
                  const playCard = () => {
                    if (clipMatches && availableClips.has(clipUrl)) playClip(clipUrl);
                    else if (currentMode === 'staff') speakPhrase(phrase.translations[staffLangCode], staffLangCode);
                    else speakPhrase(cardEnglish, 'en-AU');
                  };
                  return (
                <li
                  key={phrase.id}
                  className="phrase-card"
                >
                  <div className="flex-1 min-w-0 text-left">
                    {currentMode === 'staff' ? (
                      staffLangCode === 'en-US' ? (
                        <p className="phrase-main">{cardEnglish}</p>
                      ) : (
                      <>
                        <p className="phrase-sub mb-1">{cardEnglish}</p>
                        <p className="phrase-main text-start" lang={staffLangCode} dir={textDir(staffLangCode)}>
                          {phrase.translations[staffLangCode]}
                        </p>
                      </>
                      )
                    ) : (
                      <>
                        <p className="phrase-main text-start" lang={customerLangCode} dir={textDir(customerLangCode)}>
                          {phrase.translations[customerLangCode]}
                        </p>
                        <p className="phrase-sub mt-1">
                          {cardEnglish}
                          {phrase.english === 'How do I get to Centrelink?' && (
                            <>
                              <br />
                              <button
                                type="button"
                                className="text-base font-semibold underline mt-1 py-2"
                                style={{color: brandColors.darkTeal}}
                                lang={customerLangCode}
                                dir={textDir(customerLangCode)}
                                onClick={() => setShowQrPopup(true)}
                              >
                                {uiText(customerLangCode, 'ui_map_prompt', 'Show me a map')}
                              </button>
                            </>
                          )}
                        </p>
                      </>
                    )}
                  </div>
                  {(
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      playCard();
                    }}
                    className="play-btn"
                    style={{ backgroundColor: currentMode === 'staff' ? brandColors.darkTeal : '#B91C1C' }}
                    title="Play audio"
                    aria-label={`Play audio: ${cardEnglish}`}
                  >
                    {speakerIcon}
                  </button>
                  )}
                </li>
                  );
                })}
            </ul>
          </div>
        ))}

        {/* Suggested Phrases Section - Moved to bottom */}
        {AI_SUGGESTIONS_ENABLED && currentMode === 'staff' && (
          <div id="suggested-phrases-section" className="mb-8 p-4 bg-gray-50 rounded-lg shadow-inner">
            <h3 className="text-xl md:text-2xl font-bold text-teal-700 mb-4 pb-2 border-b-2 border-teal-200">
              Suggested Phrases
            </h3>
            <textarea
              className="w-full p-2 border border-gray-300 rounded-md focus:ring-teal-500 focus:border-teal-500 mb-3"
              rows="3"
              placeholder="Type a scenario (e.g., 'customer wants to borrow a specific book', 'someone needs help with computer reservations')"
              value={staffQuery}
              onChange={(e) => setStaffQuery(e.target.value)}
            ></textarea>
            <button
              onClick={fetchSuggestedPhrases}
              className={`w-full button-base ${isSuggesting ? 'bg-gray-400 cursor-not-allowed' : 'bg-teal-600 text-white hover:bg-teal-700'}`}
              disabled={isSuggesting}
            >
              {isSuggesting ? 'Suggesting...' : 'Suggest Phrases ✨'}
            </button>

            {suggestedPhrases.length > 0 && (
              <div className="mt-4 border-t pt-4">
                <h4 className="text-md font-semibold text-gray-700 mb-2">Suggestions:</h4>
                <ul className="space-y-3">
                  {suggestedPhrases.map((phrase, index) => (
                    <li key={index} className="bg-white p-3 rounded-md shadow-sm flex items-center justify-between">
                      <div className="flex-1 text-left">
                        <p className="text-base font-medium text-gray-800 mb-0.5">{phrase.english}</p>
                        <p className="text-lg font-semibold" style={{ color: brandColors.teal700 }}>
                          {phrase.chinese}
                        </p>
                      </div>
                      <button
                        onClick={() => speakPhrase(phrase.chinese, LANGUAGE_CODES['Mandarin'].code)} // Always speak Chinese from LLM suggestions
                        className="flex-shrink-0 p-2 rounded-full bg-teal-700 text-white hover:bg-teal-800 focus:outline-none focus:ring-2 focus:ring-teal-400 focus:ring-opacity-75"
                        title="Play audio"
                      >
                        {speakerIcon}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Language Choice Pop-up Modal */}
        {showLanguageChoicePopup && (
          <div className="popup-overlay" onClick={() => setShowLanguageChoicePopup(false)}> {/* Close on overlay click */}
            <div className="popup-content" onClick={(e) => e.stopPropagation()}> {/* Prevent clicks inside from closing */}
              <button className="popup-close" aria-label="Close" onClick={() => setShowLanguageChoicePopup(false)}>
                &times;
              </button>
              <h3 className="text-2xl font-bold text-teal-800 mb-4">I Speak...</h3>
              <ul className="flex flex-col gap-4">
                {/* Conditional rendering based on staffLanguage for order */}
                {staffLanguage === 'Cantonese' ? (
                  <>
                    {/* Cantonese Option first */}
                    {initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff') && (
                      <li className="phrase-card cursor-pointer" onClick={() => {
                        const cantonesePhrase = initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff');
                        // Always speak the Cantonese version of "I speak Cantonese" and display its native form
                        playPhrase(cantonesePhrase, LANGUAGE_CODES['Cantonese'].code);
                        setStaffLanguage('Cantonese');
                        setShowLanguageChoicePopup(false);
                      }}>
                        <div className="flex-1 min-w-0 text-left">
                          <p className="phrase-sub mb-1">I speak Cantonese.</p>
                          <p className="phrase-main">
                            {initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff').translations[LANGUAGE_CODES['Cantonese'].code] || 'I speak Cantonese.'}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            playPhrase(initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff'), LANGUAGE_CODES['Cantonese'].code);
                          }}
                          className="play-btn"
                          style={{ backgroundColor: brandColors.darkTeal }}
                          title="Play audio"
                        >
                          {speakerIcon}
                        </button>
                      </li>
                    )}
                    {/* Mandarin Option second */}
                    {initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff') && (
                      <li className="phrase-card cursor-pointer" onClick={() => {
                        const mandarinPhrase = initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff');
                        playPhrase(mandarinPhrase, LANGUAGE_CODES['Mandarin'].code);
                        setStaffLanguage('Mandarin');
                        setShowLanguageChoicePopup(false);
                      }}>
                        <div className="flex-1 min-w-0 text-left">
                          <p className="phrase-sub mb-1">I speak Mandarin.</p>
                          <p className="phrase-main">
                            {initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff').translations[LANGUAGE_CODES['Mandarin'].code] || 'I speak Mandarin.'}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            playPhrase(initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff'), LANGUAGE_CODES['Mandarin'].code);
                          }}
                          className="play-btn"
                          style={{ backgroundColor: brandColors.darkTeal }}
                          title="Play audio"
                        >
                          {speakerIcon}
                        </button>
                      </li>
                    )}
                  </>
                ) : (
                  <>
                    {/* Default: Mandarin Option first */}
                    {initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff') && (
                      <li className="phrase-card cursor-pointer" onClick={() => {
                        const mandarinPhrase = initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff');
                        playPhrase(mandarinPhrase, LANGUAGE_CODES['Mandarin'].code);
                        setStaffLanguage('Mandarin');
                        setShowLanguageChoicePopup(false);
                      }}>
                        <div className="flex-1 min-w-0 text-left">
                          <p className="phrase-sub mb-1">I speak Mandarin.</p>
                          <p className="phrase-main">
                            {initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff').translations[LANGUAGE_CODES['Mandarin'].code] || 'I speak Mandarin.'}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            playPhrase(initialPhrases.find(p => p.english === 'I speak Mandarin.' && p.type === 'staff'), LANGUAGE_CODES['Mandarin'].code);
                          }}
                          className="play-btn"
                          style={{ backgroundColor: brandColors.darkTeal }}
                          title="Play audio"
                        >
                          {speakerIcon}
                        </button>
                      </li>
                    )}
                    {/* Cantonese Option second */}
                    {initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff') && (
                      <li className="phrase-card cursor-pointer" onClick={() => {
                        const cantonesePhrase = initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff');
                        playPhrase(cantonesePhrase, LANGUAGE_CODES['Cantonese'].code);
                        setStaffLanguage('Cantonese');
                        setShowLanguageChoicePopup(false);
                      }}>
                        <div className="flex-1 min-w-0 text-left">
                          <p className="phrase-sub mb-1">I speak Cantonese.</p>
                          <p className="phrase-main">
                            {initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff').translations[LANGUAGE_CODES['Cantonese'].code] || 'I speak Cantonese.'}
                          </p>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            playPhrase(initialPhrases.find(p => p.english === 'I speak Cantonese.' && p.type === 'staff'), LANGUAGE_CODES['Cantonese'].code);
                          }}
                          className="play-btn"
                          style={{ backgroundColor: brandColors.darkTeal }}
                          title="Play audio"
                        >
                          {speakerIcon}
                        </button>
                      </li>
                    )}
                  </>
                )}
              </ul>
            </div>
          </div>
        )}

        {/* QR Code Pop-up Modal */}
        {showQrPopup && (
          <div className="popup-overlay">
            <div className="popup-content" role="dialog" aria-modal="true" aria-labelledby="qr-popup-title">
              <button className="popup-close" aria-label="Close" onClick={() => setShowQrPopup(false)}>
                &times;
              </button>
              <h3 id="qr-popup-title" className="text-2xl font-bold text-teal-800 mb-4">Directions to Centrelink</h3>
              <p className="text-lg text-gray-700 mb-4">Scan this QR code for Google Maps directions in {customerLanguage}:</p>
              <a
                href={centrelinkMapsUrlFor(customerLangCode)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block mb-4 text-teal-800 underline font-semibold"
              >
                Open directions in Google Maps (opens in a new tab)
              </a>
              <img
                src={qrCodeImageUrlFor(customerLangCode)}
                alt="QR Code for Centrelink Directions"
                className="w-48 h-48 object-contain mx-auto rounded-md" // Adjusted size for better fit with map
                onError={(e) => {
                  e.target.onerror = null;
                  e.target.src = "https://placehold.co/192x192/cccccc/333333?text=QR+Error"; // Adjusted placeholder size
                }}
              />
              <p className="text-sm text-gray-500 mt-4">Opens in Google Maps app or browser.</p>
            </div>
          </div>
        )}

        {/* Feedback Button */}
        <FeedbackButton onClick={() => setShowFeedbackModal(true)} />

        {/* Feedback Modal */}
        <FeedbackModal
          isOpen={showFeedbackModal}
          onClose={() => setShowFeedbackModal(false)}
          onSubmit={submitFeedback}
          scenario={currentMode === 'staff' ? 'Staff Mode Testing' : 'Customer Mode Testing'}
        />
      </div>
    </div>
  );
}

// Router wrapper component
function App() {
  return (
    <BrowserRouter basename="/babel-fish">
      <Routes>
        <Route path="/" element={<MainApp />} />
        {TEST_SCENARIOS_ENABLED && <Route path="/live-test-scenarios" element={<LiveTestScenarios />} />}
      </Routes>
    </BrowserRouter>
  );
}

export default App;
