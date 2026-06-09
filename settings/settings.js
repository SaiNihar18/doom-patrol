document.addEventListener('DOMContentLoaded', () => {
    const elInsta = document.getElementById('site-instagram');
  const elYoutubeShorts = document.getElementById('site-youtube-shorts');
  const elYoutubeVideos = document.getElementById('site-youtube-videos');
  const elLimitInstagramSelect = document.getElementById('limit-instagram-select');
  const elLimitInstagramCustom = document.getElementById('limit-instagram-custom');
  const elLimitYoutubeShortsSelect = document.getElementById('limit-youtube-shorts-select');
  const elLimitYoutubeShortsCustom = document.getElementById('limit-youtube-shorts-custom');
  const elLimitYoutubeVideosSelect = document.getElementById('limit-youtube-videos-select');
  const elLimitYoutubeVideosCustom = document.getElementById('limit-youtube-videos-custom');
    const elOverlay = document.getElementById('toggle-overlay');
    const elTimeSelect = document.getElementById('time-limit-select');
    const elTimeCustom = document.getElementById('time-limit-custom');
    const elScrollDetect = document.getElementById('toggle-scroll-detect');
    const elFriction = document.getElementById('toggle-friction');
    const elFrictionType = document.getElementById('friction-type');
    const elGrayscale = document.getElementById('toggle-grayscale');
    const elVoiceAssist = document.getElementById('toggle-voice-assist');
    const btnSave = document.getElementById('btn-save');
    const saveMsg = document.getElementById('save-msg');

  const setupLimitSelector = (selectEl, customEl) => {
    selectEl.addEventListener('change', (e) => {
      if (e.target.value === 'custom') {
        customEl.classList.remove('hidden');
        customEl.focus();
      } else {
        customEl.classList.add('hidden');
      }
    });
  };

  const setLimitControl = (selectEl, customEl, value) => {
    const n = parseInt(value, 10);

    if (isNaN(n) || n <= 0) {
      selectEl.value = 'none';
      customEl.value = '';
      customEl.classList.add('hidden');
      return;
    }

    const presetOption = Array.from(selectEl.options).find(opt => opt.value === String(n));
    if (presetOption) {
      selectEl.value = String(n);
      customEl.value = '';
      customEl.classList.add('hidden');
    } else {
      selectEl.value = 'custom';
      customEl.value = String(n);
      customEl.classList.remove('hidden');
    }
  };

  const getLimitValue = (selectEl, customEl) => {
    if (selectEl.value === 'none') return null;
    if (selectEl.value === 'custom') {
      const n = parseInt(customEl.value, 10);
      return (!isNaN(n) && n > 0) ? n : null;
    }

    const n = parseInt(selectEl.value, 10);
    return (!isNaN(n) && n > 0) ? n : null;
  };

  setupLimitSelector(elLimitInstagramSelect, elLimitInstagramCustom);
  setupLimitSelector(elLimitYoutubeShortsSelect, elLimitYoutubeShortsCustom);
  setupLimitSelector(elLimitYoutubeVideosSelect, elLimitYoutubeVideosCustom);
  
    // Listen for custom time dropdown change to show/hide input
    elTimeSelect.addEventListener('change', (e) => {
        if (e.target.value === 'custom') {
            elTimeCustom.classList.remove('hidden');
            elTimeCustom.focus();
        } else {
            elTimeCustom.classList.add('hidden');
        }
    });

    // Toggle visibility of friction challenge type dropdown
    elFriction.addEventListener('change', (e) => {
        if (e.target.checked) {
            elFrictionType.classList.remove('hidden');
        } else {
            elFrictionType.classList.add('hidden');
        }
    });

    // Load existing configuration
    chrome.storage.sync.get([
      "monitoredSites", 
      "siteBlockLimits",
      "reminderTimeMins", 
      "scrollDetectionEnabled", 
      "overlayEnabled",
      "frictionEnabled",
      "frictionType",
      "grayscaleEnabled",
      "voiceAssistEnabled"
    ], (res) => {
      if (res.monitoredSites) {
        elInsta.checked = !!res.monitoredSites.instagram;
        elYoutubeShorts.checked = res.monitoredSites.youtubeShorts !== undefined
          ? !!res.monitoredSites.youtubeShorts
          : !!res.monitoredSites.youtube;
        elYoutubeVideos.checked = !!res.monitoredSites.youtubeVideos;
      }

      const limits = res.siteBlockLimits || {};
      setLimitControl(elLimitInstagramSelect, elLimitInstagramCustom, limits.instagram);
      setLimitControl(
        elLimitYoutubeShortsSelect,
        elLimitYoutubeShortsCustom,
        limits.youtubeShorts !== undefined ? limits.youtubeShorts : limits.youtube
      );
      setLimitControl(elLimitYoutubeVideosSelect, elLimitYoutubeVideosCustom, limits.youtubeVideos);

      elOverlay.checked = res.overlayEnabled !== false; // default true
      elScrollDetect.checked = res.scrollDetectionEnabled !== false;
      elFriction.checked = !!res.frictionEnabled;

      // Update friction type select visibility and value
      if (res.frictionEnabled) {
          elFrictionType.classList.remove('hidden');
      } else {
          elFrictionType.classList.add('hidden');
      }
      elFrictionType.value = res.frictionType || 'delay';
      
      elGrayscale.checked = !!res.grayscaleEnabled;
      elVoiceAssist.checked = !!res.voiceAssistEnabled;

      // Handle custom vs preset time loading
      const savedTime = res.reminderTimeMins || 7;
      let isPreset = false;
      Array.from(elTimeSelect.options).forEach(opt => {
          if (opt.value === String(savedTime)) isPreset = true;
      });

      if (isPreset) {
          elTimeSelect.value = savedTime;
      } else {
          elTimeSelect.value = 'custom';
          elTimeCustom.value = savedTime;
          elTimeCustom.classList.remove('hidden');
      }
    });
  
    btnSave.addEventListener('click', () => {
      // Determine time
      let finalTime = 7;
      if (elTimeSelect.value === 'custom') {
          finalTime = parseInt(elTimeCustom.value, 10);
          if (isNaN(finalTime) || finalTime < 1) finalTime = 1;
      } else {
          finalTime = parseInt(elTimeSelect.value, 10);
      }

      const config = {
        monitoredSites: {
          instagram: elInsta.checked,
          youtubeShorts: elYoutubeShorts.checked,
          youtubeVideos: elYoutubeVideos.checked,
          twitter: false,
          reddit: false
        },
        siteBlockLimits: {
          instagram: getLimitValue(elLimitInstagramSelect, elLimitInstagramCustom),
          youtubeShorts: getLimitValue(elLimitYoutubeShortsSelect, elLimitYoutubeShortsCustom),
          youtubeVideos: getLimitValue(elLimitYoutubeVideosSelect, elLimitYoutubeVideosCustom),
          twitter: null,
          reddit: null
        },
        reminderTimeMins: finalTime,
        scrollDetectionEnabled: elScrollDetect.checked,
        overlayEnabled: elOverlay.checked,
        frictionEnabled: elFriction.checked,
        frictionType: elFrictionType.value,
        grayscaleEnabled: elGrayscale.checked,
        voiceAssistEnabled: elVoiceAssist.checked
      };
  
      chrome.storage.sync.set(config, () => {
        saveMsg.classList.add('visible');
        setTimeout(() => {
          saveMsg.classList.remove('visible');
        }, 3000);
      });
    });
  });
