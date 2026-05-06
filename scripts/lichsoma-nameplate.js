/**
 * LichSOMA Nameplate Module
 * 토큰의 이름표 폰트와 크기를 변경하고 긴 이름을 개행 처리하는 모듈입니다.
 */

class NameplateManager {
  static MODULE_ID = "lichsoma-nameplate";
  static _fontChoicesUpdated = false;
  static _patchedNameplateMethod = null;
  static _nameplateOverlay = null;
  // alwaysOnTop 동작: 원본 nameplate는 토큰에 두고, 오버레이에 복제 텍스트를 유지
  static _overlayTextByTokenId = new Map(); // tokenId -> PIXI.Text
  static _overlayTickerFn = null;

  /**
   * `document.fonts` / 월드 설정에 들어간 패밀리 이름 앞뒤의 ASCII 따옴표 제거.
   * 브라우저가 `"이름"` 형태로 반환하거나 저장된 경우 CSS `font-family: "이름"`과 맞추기 위함.
   * (참조: lichsoma-speaker-selector)
   */
  static _normalizeFontFamilyName(name) {
    if (name == null) return "";
    const s = String(name).trim();
    if (!s) return "";
    return s.replace(/^['"]+|['"]+$/g, "").trim();
  }

  /**
   * 모듈 초기화
   */
  static init() {
    // 모듈 설정 등록
    this.registerSettings();
  }

  /**
   * 모듈 설정 등록
   */
  static registerSettings() {
    // 즉시 설정 등록하되, 폰트 목록은 나중에 업데이트
    const initialFonts = {
      'default': game.i18n.localize("LICHSOMA_NAMEPLATE.Font.Default")
    };

    const nameplateFontSetting = game.settings.register(this.MODULE_ID, "nameplateFont", {
      name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.Font.Name"),
      hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.Font.Hint"),
      scope: "world",
      config: true,
      type: String,
      choices: initialFonts,
      default: "default",
      onChange: () => {
        this.applyNameplateStyles();
      }
    });

    game.settings.register(this.MODULE_ID, "nameplateFontSize", {
      name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.FontSize.Name"),
      hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.FontSize.Hint"),
      scope: "world",
      config: true,
      type: Number,
      default: 16,
      range: {
        min: 8,
        max: 48,
        step: 1
      },
      onChange: () => {
        this.applyNameplateStyles();
      }
    });

    game.settings.register(this.MODULE_ID, "nameplateLineBreak", {
      name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.LineBreak.Name"),
      hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.LineBreak.Hint"),
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      requiresReload: true,
      onChange: () => {
        // 설정 변경을 즉시 반영하려면 전체 리로드가 가장 확실하고 코드가 깔끔하다.
        foundry?.utils?.debouncedReload?.() ?? window.location.reload();
      }
    });

    game.settings.register(this.MODULE_ID, "nameplateAlwaysOnTop", {
      name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.AlwaysOnTop.Name"),
      hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.AlwaysOnTop.Hint"),
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      requiresReload: true,
      onChange: () => {
        foundry?.utils?.debouncedReload?.() ?? window.location.reload();
      }
    });

    // Double Cross 3rd 시스템 전용 설정
    if (game.system.id === "dx3rd-fvtt") {
      game.settings.register(this.MODULE_ID, "dx3rdFont100", {
        name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.Font100.Name"),
        hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.Font100.Hint"),
        scope: "world",
        config: true,
        type: String,
        choices: initialFonts,
        default: "default",
        onChange: () => {
          this.applyNameplateStyles();
        }
      });

      game.settings.register(this.MODULE_ID, "dx3rdFont160", {
        name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.Font160.Name"),
        hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.Font160.Hint"),
        scope: "world",
        config: true,
        type: String,
        choices: initialFonts,
        default: "default",
        onChange: () => {
          this.applyNameplateStyles();
        }
      });

      game.settings.register(this.MODULE_ID, "dx3rdFont220", {
        name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.Font220.Name"),
        hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.Font220.Hint"),
        scope: "world",
        config: true,
        type: String,
        choices: initialFonts,
        default: "default",
        onChange: () => {
          this.applyNameplateStyles();
        }
      });

      game.settings.register(this.MODULE_ID, "dx3rdCodeNameDisplayMode", {
        name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.CodeNameMode.Name"),
        hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.CodeNameMode.Hint"),
        scope: "world",
        config: true,
        type: String,
        choices: {
          none: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.CodeNameMode.Choice.None"),
          always: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.CodeNameMode.Choice.Always"),
          combat: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.DX3rd.CodeNameMode.Choice.Combat")
        },
        default: "none",
        onChange: () => {
          // 리로드 없이 즉시 반영 가능
          this.applyNameplateStyles();
        }
      });
    }

    // 폰트가 로드될 때까지 기다린 후 폰트 목록 업데이트
    this.waitForFontsAndUpdate();
  }

  /**
   * 폰트 로드 완료를 기다린 후 폰트 목록 업데이트
   */
  static waitForFontsAndUpdate() {
    // document.fonts.ready를 사용하여 폰트 로드 완료 대기
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        // 폰트 로드 완료 후 약간의 딜레이를 두고 업데이트 (CONFIG.fontDefinitions 준비 대기)
        setTimeout(() => {
          this.updateFontChoices();
        }, 500);
      }).catch(() => {
        // 폰트 API 실패 시 폴백으로 일정 시간 후 업데이트
        setTimeout(() => {
          this.updateFontChoices();
        }, 1000);
      });
    } else {
      // 폰트 API가 없는 경우 폴백
      setTimeout(() => {
        this.updateFontChoices();
      }, 1000);
    }
    
    // 최대 대기 시간 설정 (5초 후에는 강제로 업데이트)
    setTimeout(() => {
      this.updateFontChoices(true);
    }, 5000);
    
    // 추가로 10초 후에도 한 번 더 업데이트 (늦게 로드되는 폰트 대응)
    setTimeout(() => {
      this.updateFontChoices(true);
    }, 10000);
  }

  /**
   * 폰트 선택 옵션 업데이트
   * @param {boolean} force - true인 경우 강제로 업데이트 (플래그 무시)
   */
  static updateFontChoices(force = false) {
    // 이미 업데이트된 경우 스킵 (중복 실행 방지) - force가 true면 무시
    if (!force && this._fontChoicesUpdated) {
      return;
    }

    try {
      const availableFonts = this.getAvailableFonts();
      
      // 현재 선택된 폰트 값 가져오기
      const rawFont = game.settings.get(this.MODULE_ID, "nameplateFont");
      const currentFont = this._normalizeFontFamilyName(rawFont);
      
      // 현재 선택된 폰트가 새 목록에 없으면 추가
      if (currentFont && currentFont !== 'default' && !availableFonts[currentFont]) {
        availableFonts[currentFont] = currentFont;
      }
      
      // 설정 메뉴에서 폰트 선택 옵션 업데이트
      const setting = game.settings.settings.get(`${this.MODULE_ID}.nameplateFont`);
      if (setting) {
        setting.choices = availableFonts;
        this._fontChoicesUpdated = true;
      }

      // DX3rd 시스템 전용 설정도 업데이트
      if (game.system.id === "dx3rd-fvtt") {
        const dx3rdSettings = [
          `${this.MODULE_ID}.dx3rdFont100`,
          `${this.MODULE_ID}.dx3rdFont160`,
          `${this.MODULE_ID}.dx3rdFont220`
        ];
        
        dx3rdSettings.forEach(settingKey => {
          const dxSetting = game.settings.settings.get(settingKey);
          if (dxSetting) {
            // 각 DX3rd 설정의 현재 값도 확인하여 보존
            const rawDxFont = game.settings.get(this.MODULE_ID, settingKey.split('.')[1]);
            const currentDxFont = this._normalizeFontFamilyName(rawDxFont);
            if (currentDxFont && currentDxFont !== 'default' && !availableFonts[currentDxFont]) {
              availableFonts[currentDxFont] = currentDxFont;
            }
            dxSetting.choices = availableFonts;
          }
        });
      }
    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.FontChoicesUpdateFailed"), error);
    }
  }

  /**
   * 폰트 목록 강제 업데이트 (외부 호출용)
   * @param {boolean} force - true인 경우 강제로 업데이트
   */
  static _updateFontChoices(force = true) {
    this.updateFontChoices(force);
  }

  /**
   * 브라우저에서 사용 가능한 폰트 목록 가져오기
   */
  static getAvailableFonts() {
    try {
      const loadedFonts = [];
      
      // document.fonts API 사용 (lichsoma-crosshair와 동일 방식)
      try {
        if (document.fonts && document.fonts.forEach) {
          document.fonts.forEach(font => {
            const family = font.family;
            if (family && typeof family === 'string') {
              const n = this._normalizeFontFamilyName(family);
              if (n) loadedFonts.push(n);
            }
          });
        }
      } catch (e) {
        // document.fonts 접근 실패 (무시)
      }
      
      // 제외할 폰트들 (패턴 매칭)
      const excludePatterns = [
        'modesto condensed',
        'modesto',
        'amiri',
        'signika',
        'bruno ace',
        'font awesome',
        'fontawesome',
        'fallback'
      ];
      
      // 필터링 및 중복 제거
      const filteredFonts = loadedFonts.filter(font => {
        if (!font || typeof font !== 'string') return false;
        const lowerFont = font.toLowerCase().trim();
        return !excludePatterns.some(pattern => lowerFont.includes(pattern));
      });
      
      const uniqueFonts = [...new Set(filteredFonts)];
      
      // 기본 폰트와 결합 (default는 항상 포함)
      const allFonts = ['default', ...uniqueFonts.filter(f => f && f.trim() !== '' && f !== 'default')];
      
      // 폰트 정렬: default를 제외하고 한글, 영어, 숫자 순으로 정렬
      const sortedFonts = allFonts.sort((a, b) => {
        // default는 항상 맨 앞
        if (a === 'default') return -1;
        if (b === 'default') return 1;
        
        // 나머지는 localeCompare로 정렬 (한글, 영어, 숫자 순)
        return a.localeCompare(b, ['ko', 'en'], { numeric: true, sensitivity: 'base' });
      });
      
      // 선택 객체 생성
      const fontChoices = {};
      sortedFonts.forEach(font => {
        if (font === 'default') {
          fontChoices[font] = game.i18n.localize("LICHSOMA_NAMEPLATE.Font.Default");
        } else {
          fontChoices[font] = font;
        }
      });
      
      return fontChoices;
    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.FontListFetchFailed"), error);
      return {
        'default': game.i18n.localize("LICHSOMA_NAMEPLATE.Font.Default"),
        'Arial': 'Arial',
        'Times New Roman': 'Times New Roman',
        'Courier New': 'Courier New',
        'Verdana': 'Verdana',
        'Georgia': 'Georgia'
      };
    }
  }

  /**
   * 준비 완료 시 실행
   */
  static ready() {
    // 모듈 API 노출 (외부에서 폰트 목록 업데이트 등 호출 가능)
    const module = game.modules.get(this.MODULE_ID);
    if (module) {
      module.api = {
        NameplateManager: this
      };
    }
    
    // 네임플레이트 생성 과정 패치 (초기 렌더링 시점에 스타일 적용)
    this.patchNameplateCreation();
    
    // 초기 적용 (이미 패치되어 있지만 기존 토큰들을 위해)
    setTimeout(() => {
      this.applyNameplateStyles();
    }, 1000);
    
    // 캔버스 준비 시 스타일 새로고침
    Hooks.on("canvasReady", () => {
      this.ensureOverlayContainer();
      setTimeout(() => {
        this.applyNameplateStyles();
      }, 500);
    });

    // v14: 토큰이 처음 그려질 때도 반영
    Hooks.on?.("drawToken", (token) => {
      setTimeout(() => this.updateTokenNameplate(token), 0);
    });
    
    // 설정 화면이 열릴 때 즉시 갱신 및 드롭다운 옵션 DOM 반영
    Hooks.on('renderSettingsConfig', (app, html, data) => {
      // Foundry 버전에 따라 data.namespace가 없을 수 있어, 실제 DOM에 이 모듈 select가 있는지로 판단한다.
      try {
        const root = html?.[0] ?? html;
        const selects = root?.querySelectorAll?.(`select[name*='${this.MODULE_ID}']`);
        if (!selects || selects.length === 0) return;

        // 폰트 선택지 강제 갱신 (설정 화면 열 때마다)
        this.updateFontChoices(true);

        const choices = this.getAvailableFonts();
        selects.forEach(select => {
          const settingKey = select.name.replace(`${this.MODULE_ID}.`, '');
          const current = game.settings.get(this.MODULE_ID, settingKey);
          select.innerHTML = '';
          Object.entries(choices).forEach(([value, label]) => {
            const opt = document.createElement('option');
            opt.value = value;
            opt.textContent = label;
            if (value === current) opt.selected = true;
            select.appendChild(opt);
          });
        });
      } catch (_) {}
    });

    // 토큰이 새로고침될 때 스타일 재적용
    Hooks.on("refreshToken", (token) => {
      setTimeout(() => {
        this.updateTokenNameplate(token);
      }, 100);
    });

    // 토큰이 생성될 때 스타일 적용
    Hooks.on("createToken", (tokenDocument, options, userId) => {
      setTimeout(() => {
        const token = canvas.tokens.get(tokenDocument.id);
        if (token) {
          this.updateTokenNameplate(token);
        }
      }, 200);
    });

    // 이름표가 렌더될 때 스타일 적용
    Hooks.on("controlToken", (token, controlled) => {
      setTimeout(() => {
        this.updateTokenNameplate(token);
      }, 100);
    });

    // 토큰이 업데이트될 때
    Hooks.on("updateToken", (tokenDocument, changes, options, userId) => {
      setTimeout(() => {
        const token = canvas.tokens.get(tokenDocument.id);
        if (token) {
          this.updateTokenNameplate(token);
        }
      }, 100);
    });

    // 이름표 표시/숨김 상태 변경 시
    Hooks.on("toggleTokenHUD", (hud, token, html) => {
      setTimeout(() => {
        this.updateTokenNameplate(token);
      }, 50);
    });

    // DX3rd 시스템: Actor 업데이트 시 침식률 변경 감지
    if (game.system.id === "dx3rd-fvtt") {
      Hooks.on("updateActor", (actor, changes, options, userId) => {
        // 침식률이 변경되었는지 확인
        if (changes.system?.attributes?.encroachment?.value !== undefined) {
          // 해당 액터의 토큰들을 모두 업데이트
          setTimeout(() => {
            if (canvas.tokens) {
              canvas.tokens.placeables.forEach(token => {
                if (token.actor?.id === actor.id) {
                  this.updateTokenNameplate(token);
                }
              });
            }
          }, 100);
        }
      });
    }

    // dx3rd-fvtt: 전투 상태 변화에 따라 코드네임 표시 조건이 달라지므로 즉시 갱신
    if (game.system.id === "dx3rd-fvtt") {
      const refreshAfterCombatChange = () => {
        // 토큰이 선택된 상태에서도 바로 반영되도록 전체 토큰에 대해 재적용
        setTimeout(() => this.applyNameplateStyles(), 0);
      };

      Hooks.on?.("combatStart", refreshAfterCombatChange);
      Hooks.on?.("updateCombat", (combat, changes) => {
        if (changes?.round !== undefined || changes?.turn !== undefined || changes?.started !== undefined) {
          refreshAfterCombatChange();
        }
      });
      Hooks.on?.("createCombatant", refreshAfterCombatChange);
      Hooks.on?.("updateCombatant", refreshAfterCombatChange);
      Hooks.on?.("deleteCombatant", refreshAfterCombatChange);
      Hooks.on?.("deleteCombat", refreshAfterCombatChange);
    }
  }

  /**
   * 네임플레이트 생성 과정 패치 (초기 렌더링 시점에 스타일 적용)
   */
  static patchNameplateCreation() {
    try {
      const TokenClass = CONFIG.Token?.objectClass;
      if (!TokenClass || !TokenClass.prototype) {
        console.warn(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.TokenClassNotFound"));
        return;
      }

      // Foundry 버전에 따라 네임플레이트 생성/갱신 메서드명이 바뀔 수 있어,
      // 존재하는 후보 중 하나를 찾아 "호출 직후 스타일 적용"을 주입한다.
      const candidates = ["_refreshNameplate", "_drawNameplate", "refresh"];
      const self = this;

      const patchAfter = (methodName) => {
        const original = TokenClass.prototype[methodName];
        if (typeof original !== "function") return false;
        if (original._lichsomaPatched) return true;

        TokenClass.prototype[methodName] = function (...args) {
          const result = original.apply(this, args);
          try {
            if (this?.nameplate) self.updateTokenNameplate(this);
          } catch (e) {
            // noop
          }
          return result;
        };

        TokenClass.prototype[methodName]._lichsomaPatched = true;
        self._patchedNameplateMethod = methodName;
        return true;
      };

      let patched = false;
      for (const methodName of candidates) {
        patched = patchAfter(methodName);
        if (patched) break;
      }

      if (!patched) {
        console.warn(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.NameplatePatchTargetNotFound"));
      }
    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.NameplatePatchFailed"), error);
    }
  }

  /**
   * 폰트 설정 가져오기 (공통 로직)
   */
  static getFontSettings(token) {
    let selectedFont = game.settings.get(this.MODULE_ID, "nameplateFont");
    const fontSize = game.settings.get(this.MODULE_ID, "nameplateFontSize");
    
    // DX3rd 시스템: 침식률에 따라 폰트 자동 변경
    if (game.system.id === "dx3rd-fvtt") {
      const dx3rdFont = this.getDX3rdFontByEncroachment(token);
      if (dx3rdFont) {
        selectedFont = dx3rdFont;
      }
    }
    
    // 폰트 설정
    let fontFamily = "Arial, sans-serif";
    if (selectedFont !== 'default') {
      fontFamily = `"${selectedFont}", Arial, sans-serif`;
    }

    return { fontFamily, fontSize };
  }

  /**
   * PIXI 텍스트 이름표: CSS로는 잡히지 않으므로 lineHeight/padding으로 줄 간격·클리핑 완화
   * (픽셀 폰트 등은 메트릭이 커서 상단이 잘리기 쉬움)
   */
  static _applyPixiNameplateLineMetrics(styleProps, fontSize) {
    const fs = Number(fontSize) || 16;
    // 요청: 줄 높이 ~1.2rem 수준 — PIXI는 px 기준이라 글자 크기 대비 비율로 맞춤
    styleProps.lineHeight = Math.max(Math.round(fs * 1.2), fs + 2);
    // 텍스처 여유(특히 ascent 큰 폰트)
    styleProps.padding = Math.max(4, Math.round(fs * 0.2));
  }

  /**
   * 이름표 스타일 적용
   */
  static applyNameplateStyles() {
    if (!canvas?.tokens) return;

    canvas.tokens.placeables.forEach(token => {
      this.updateTokenNameplate(token);
    });
  }

  /**
   * DX3rd 침식률에 따른 폰트 결정
   */
  static getDX3rdFontByEncroachment(token) {
    if (game.system.id !== "dx3rd-fvtt") {
      return null;
    }

    // 토큰의 액터에서 침식률 가져오기
    const actor = token.actor;
    if (!actor || actor.system?.attributes?.encroachment?.value === undefined) {
      return null;
    }

    const encroachment = actor.system.attributes.encroachment.value;

    // 침식률 범위에 따라 폰트 결정 (높은 것부터 체크)
    if (encroachment >= 220) {
      const font = game.settings.get(this.MODULE_ID, "dx3rdFont220");
      if (font && font !== "default") {
        return font;
      }
    }
    
    if (encroachment >= 160) {
      const font = game.settings.get(this.MODULE_ID, "dx3rdFont160");
      if (font && font !== "default") {
        return font;
      }
    }
    
    if (encroachment >= 100) {
      const font = game.settings.get(this.MODULE_ID, "dx3rdFont100");
      if (font && font !== "default") {
        return font;
      }
    }

    return null;
  }

  /**
   * 개별 토큰의 이름표 업데이트
   */
  static updateTokenNameplate(token) {
    if (!token) return;

    try {
      const { fontFamily, fontSize } = this.getFontSettings(token);
      const processedName = this.getTokenNameplateText(token);

      // FoundryVTT의 토큰 이름표 구조에 맞게 스타일 적용
      this.applyNameplateStylesToToken(token, fontFamily, fontSize, processedName);

    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.TokenNameplateUpdateFailed"), error);
    }
  }

  /**
   * 토큰 이름표에 실제로 표시할 텍스트 생성
   * - 기본: 이름(개행 설정 적용)
   * - dx3rd-fvtt: system.codeName이 있으면 {코드네임}을 첫 줄에 추가(개행 설정 미적용)
   */
  static getTokenNameplateText(token) {
    const baseName = token?.name ?? '';
    const nameLine = this.processTokenName(baseName);

    if (game.system.id !== "dx3rd-fvtt") return nameLine;

    const mode = game.settings.get(this.MODULE_ID, "dx3rdCodeNameDisplayMode") ?? "none";
    if (mode === "none") return nameLine;

    const codeNameRaw = token?.actor?.system?.codeName;
    const codeName = this._normalizeFontFamilyName(String(codeNameRaw ?? '')); // 따옴표 정규화 재사용
    if (!codeName) return nameLine;

    if (mode === "combat") {
      const combat = game.combat;
      // 컴뱃이 생성만 된 상태(라운드 0)에서는 표시하지 않음. 실제로 시작되어 라운드가 있을 때만 표시.
      if (!this._isCombatStarted(combat)) return nameLine;
      const isCombatant =
        !!token?.combatant ||
        !!combat?.combatants?.some?.(c => c?.tokenId === token?.id);
      if (!isCombatant) return nameLine;
    }

    return `"${codeName}"<br>${nameLine}`;
  }

  /**
   * "전투 중에 표시"는 컴뱃이 실제로 시작되어 라운드가 존재할 때만 적용
   */
  static _isCombatStarted(combat) {
    if (!combat) return false;
    const round = Number(combat.round ?? 0);
    if (Number.isFinite(round) && round >= 1) return true;
    // 일부 버전/상태에서 started 플래그가 있을 수 있음
    if (combat.started === true) return true;
    return false;
  }

  /**
   * 이름표를 최상단으로 분리 표시하기 위한 컨테이너 확보
   * - 토큰 이동/줌/팬에 좌표가 안정적으로 따라오려면 canvas.stage(캔버스 변환을 공유) 쪽에 붙이는 편이 안전하다.
   */
  static ensureOverlayContainer() {
    try {
      const parent = canvas?.stage;
      if (!parent) return null;
      if (this._nameplateOverlay && !this._nameplateOverlay.destroyed) return this._nameplateOverlay;

      const c = new PIXI.Container();
      c.name = "lichsoma-nameplate-overlay";
      c.sortableChildren = true;
      c.zIndex = 999999;
      c.eventMode = "none";

      // stage가 sortableChildren=false 인 경우 대비
      parent.sortableChildren = true;
      parent.addChild(c);
      this._nameplateOverlay = c;

      // 매 프레임 오버레이 위치 갱신(이동/드래그 시 잔상 방지)
      this._startOverlayTicker();
      return c;
    } catch (e) {
      console.warn(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.OverlayContainerCreateFailed"), e);
      return null;
    }
  }

  static _startOverlayTicker() {
    try {
      if (!canvas?.app?.ticker) return;
      if (this._overlayTickerFn) return;

      this._overlayTickerFn = () => {
        try {
          if (!canvas?.tokens) return;
          const enabled = game.settings.get(this.MODULE_ID, "nameplateAlwaysOnTop");
          if (!enabled) return;

          // 현재 캔버스에 없는 토큰은 정리
          const alive = new Set(canvas.tokens.placeables.map(t => t?.id).filter(Boolean));
          for (const [tokenId, txt] of this._overlayTextByTokenId.entries()) {
            if (!alive.has(tokenId) || txt?.destroyed) {
              try { txt?.parent?.removeChild(txt); } catch (_) {}
              this._overlayTextByTokenId.delete(tokenId);
            }
          }

          // 보이는 토큰들 위치 갱신
          for (const token of canvas.tokens.placeables) {
            if (!token?.id) continue;
            this.placeNameplateOnTop(token);
          }
        } catch (_) {}
      };

      canvas.app.ticker.add(this._overlayTickerFn);
    } catch (e) {
      console.warn(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.OverlayTickerStartFailed"), e);
    }
  }

  /**
   * alwaysOnTop: 오버레이 복제 텍스트의 좌표를 토큰에 맞춰 갱신한다.
   */
  static placeNameplateOnTop(token) {
    try {
      const enabled = game.settings.get(this.MODULE_ID, "nameplateAlwaysOnTop");
      if (!enabled) return;

      const overlay = this.ensureOverlayContainer();
      if (!overlay) return;

      const tokenId = token.id;
      const txt = this._overlayTextByTokenId.get(tokenId);
      if (!txt) return;

      const np = token?.nameplate;
      if (!np) return;

      // 오프셋(토큰 로컬 좌표의 nameplate 위치)을 저장해두고, 이후엔 token 기준으로 전역좌표를 계산한다.
      const dataKey = "__lichsomaNameplateOffset";
      const deferKey = "__lichsomaOverlayZeroDefer";

      // 매번 최신 nameplate.position으로 갱신 (신규 토큰 첫 프레임은 (0,0)일 수 있음)
      const ox = np.position?.x ?? 0;
      const oy = np.position?.y ?? 0;
      token[dataKey] = { x: ox, y: oy };
      if (ox === 0 && oy === 0) {
        const n = (token[deferKey] ?? 0) + 1;
        token[deferKey] = n;
        if (n < 20) return;
      } else {
        token[deferKey] = 0;
      }

      const offset = token[dataKey];
      if (!offset || typeof offset.x !== "number" || typeof offset.y !== "number") return;

      // token 로컬 오프셋 -> 캔버스 전역좌표 -> overlay 로컬좌표
      const global = token.toGlobal?.(new PIXI.Point(offset.x, offset.y));
      if (!global) return;

      if (txt.parent !== overlay) overlay.addChild(txt);

      const local = overlay.toLocal(global);
      txt.position.set(local.x, local.y);
      txt.zIndex = 999999;
      txt.visible = token.visible;
      txt.alpha = token.alpha ?? 1;
    } catch (e) {
      // noop
    }
  }

  static _syncOverlayText(token, processedText, textStyle) {
    try {
      const enabled = game.settings.get(this.MODULE_ID, "nameplateAlwaysOnTop");
      if (!enabled) return;

      const overlay = this.ensureOverlayContainer();
      if (!overlay) return;

      const tokenId = token?.id;
      if (!tokenId) return;

      // 원본 nameplate는 토큰에 두고 숨김 (Foundry 내부 갱신과 충돌 방지)
      if (token?.nameplate) {
        token.nameplate.renderable = false;
        token.nameplate.visible = false;
      }

      let txt = this._overlayTextByTokenId.get(tokenId);
      if (!txt || txt.destroyed) {
        txt = new PIXI.Text("", textStyle);
        if (txt.anchor?.set) txt.anchor.set(0.5);
        txt.zIndex = 999999;
        txt.eventMode = "none";
        overlay.addChild(txt);
        this._overlayTextByTokenId.set(tokenId, txt);
      }

      // 스타일/텍스트 동기화
      if (textStyle) txt.style = textStyle;
      txt.text = String(processedText ?? '').replace(/<br>/g, '\n');

      // 위치 갱신
      this.placeNameplateOnTop(token);
    } catch (_) {}
  }

  /**
   * 토큰 이름 처리 (중간 공백을 <br>로 변환)
   */
  static processTokenName(name) {
    if (!name) return name;

    // 설정으로 개행 기능을 켜고 끌 수 있게 함
    try {
      const enabled = game.settings.get(this.MODULE_ID, "nameplateLineBreak");
      if (!enabled) return name;
    } catch (_) {
      // settings 접근 실패 시에는 기존 동작 유지
    }

    // 공백(여러 칸 포함) 단위로 모두 줄바꿈 처리
    const words = String(name).trim().split(/\s+/).filter(Boolean);
    if (words.length <= 1) return name;
    return words.join('<br>');
  }

  /**
   * 토큰에 이름표 스타일 적용
   */
  static applyNameplateStylesToToken(token, fontFamily, fontSize, processedName) {
    try {
      // 토큰 이름표가 없는 경우 재시도
      if (!token.nameplate) {
        setTimeout(() => {
          this.updateTokenNameplate(token);
        }, 200);
        return;
      }

      const nameplate = token.nameplate;
      
      // FoundryVTT v13에서 토큰 이름표 구조 파악
      let textObject = null;
      
      // 방법 1: 직접적인 text 속성 확인 (PIXI Text 객체인지 확인)
      if (nameplate.text && typeof nameplate.text === 'object' && nameplate.text.style !== undefined) {
        textObject = nameplate.text;
      }
      
      // 방법 2: children에서 텍스트 객체 찾기
      if (!textObject && nameplate.children && nameplate.children.length > 0) {
        for (let child of nameplate.children) {
          if (typeof child === 'object' && child.style !== undefined) {
            textObject = child;
            break;
          }
        }
      }
      
      // 방법 3: _text 속성 확인 (일부 버전에서 사용)
      if (!textObject && nameplate._text && typeof nameplate._text === 'object' && nameplate._text.style !== undefined) {
        textObject = nameplate._text;
      }
      
      // 방법 4: 이름표 객체 자체가 텍스트인 경우 확인
      if (!textObject && typeof nameplate === 'object' && nameplate.style !== undefined) {
        textObject = nameplate;
      }
      
      // 방법 5: 모든 속성을 검사해서 PIXI Text 객체 찾기
      if (!textObject) {
        for (let key in nameplate) {
          if (nameplate.hasOwnProperty(key)) {
            const prop = nameplate[key];
            if (typeof prop === 'object' && prop !== null && prop.style !== undefined) {
              // PIXI Text 객체인지 확인
              if (prop.constructor && prop.constructor.name === 'Text') {
                textObject = prop;
                break;
              }
            }
          }
        }
      }

      // PIXI Text 객체인지 최종 확인
      if (textObject && typeof textObject === 'object' && textObject.style !== undefined && typeof textObject.style === 'object') {
        
        try {
          // 기존 스타일 복사
          const currentStyle = textObject.style;
          const styleProps = {};
          
          // 기존 스타일의 모든 속성을 복사
          if (currentStyle && typeof currentStyle === 'object') {
            Object.keys(currentStyle).forEach(key => {
              if (currentStyle[key] !== undefined) {
                styleProps[key] = currentStyle[key];
              }
            });
          }
          
          // 새로운 스타일 속성 적용
          styleProps.fontFamily = fontFamily;
          styleProps.fontSize = fontSize;
          styleProps.align = 'center';
          styleProps.wordWrap = false;
          styleProps.breakWords = false;
          this._applyPixiNameplateLineMetrics(styleProps, fontSize);
          
          // 새로운 스타일 생성 및 적용
          const newStyle = new PIXI.TextStyle(styleProps);
          textObject.style = newStyle;
          
          // 텍스트 내용 업데이트 - codeName/개행 등 모든 경우를 반영
          const processedText = String(processedName ?? '').replace(/<br>/g, '\n');
          if (typeof textObject.text === 'string' || textObject.text === undefined) {
            textObject.text = processedText;
          }
          // PIXI 내부 TextMetrics 캔버스가 준비되지 않은 타이밍에 updateText(true)를 호출하면
          // getContext null로 예외가 날 수 있어, 강제 호출은 피하고 다음 렌더에서 갱신되게 둔다.
          if (textObject.dirty !== undefined) textObject.dirty = true;

          // alwaysOnTop: 오버레이 복제 텍스트에 동일한 내용/스타일 반영
          this._syncOverlayText(token, processedName, newStyle);
        } catch (styleError) {
          console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.StyleApplyFailed"), styleError);
        }
      }

      // alwaysOnTop를 켰다면 placeNameplateOnTop는 ticker에서 계속 호출됨

    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.NameplateStyleApplyFailed"), error, token);
    }
  }

  /**
   * CSS를 통한 스타일 오버라이드 적용
   */
  static applyCSSOverride(token, fontFamily, fontSize, processedName) {
    try {
      // 토큰 ID와 데이터 속성 확인
      const tokenId = token.id || token._id;
      
      if (!tokenId) {
        return;
      }
      
      // 기존 스타일 제거
      const existingStyle = document.getElementById(`lichsoma-style-${tokenId}`);
      if (existingStyle) {
        existingStyle.remove();
      }
      
      // 새로운 스타일 생성 (더 강력한 셀렉터 사용)
      const style = document.createElement('style');
      style.id = `lichsoma-style-${tokenId}`;
      
      // 안전한 CSS 생성 (문자열 이스케이프)
      const safeFontFamily = fontFamily.replace(/"/g, '\\"');
      const safeTokenId = String(tokenId).replace(/"/g, '\\"');
      
      style.textContent = `
        /* 토큰 이름표 스타일 오버라이드 */
        [data-token-id="${safeTokenId}"] .nameplate,
        #board [data-token-id="${safeTokenId}"] .nameplate,
        #canvas [data-token-id="${safeTokenId}"] .nameplate {
          font-family: "${safeFontFamily}" !important;
          font-size: ${fontSize}px !important;
          text-align: center !important;
        }
        
        [data-token-id="${safeTokenId}"] .nameplate text,
        #board [data-token-id="${safeTokenId}"] .nameplate text,
        #canvas [data-token-id="${safeTokenId}"] .nameplate text {
          font-family: "${safeFontFamily}" !important;
          font-size: ${fontSize}px !important;
          text-anchor: middle !important;
          dominant-baseline: middle !important;
        }
        
        /* FoundryVTT v13의 새로운 구조 대응 */
        .token[id*="${safeTokenId}"] .nameplate,
        .token[data-token-id="${safeTokenId}"] .nameplate {
          font-family: "${safeFontFamily}" !important;
          font-size: ${fontSize}px !important;
          text-align: center !important;
        }
      `;
      
      document.head.appendChild(style);
      
      // 토큰 이름표 텍스트 내용도 업데이트 (개행 처리)
      if (processedName) {
        this.updateTokenNameText(token, processedName);
      }
      
    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.CssOverrideFailed"), error);
    }
  }

  /**
   * 토큰 이름 텍스트 내용 업데이트 (개행 처리)
   */
  static updateTokenNameText(token, processedName) {
    try {
      // 처리된 이름이 원본과 다른 경우
      if (processedName !== token.name && processedName.includes('<br>')) {
        // DOM 요소에서 텍스트 직접 업데이트 시도
        setTimeout(() => {
          const tokenElement = token.element;
          if (tokenElement) {
            const nameplateElements = tokenElement.querySelectorAll('.nameplate, [nameplate]');
            nameplateElements.forEach(element => {
              // SVG text 요소들 찾기
              const textElements = element.querySelectorAll('text, tspan');
              textElements.forEach(textEl => {
                if (textEl.textContent === token.name && processedName.includes('<br>')) {
                  const newText = processedName.replace(/<br>/g, '\n');
                  textEl.textContent = newText;
                }
              });
            });
          }
        }, 100);
      }
    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.TokenNameTextUpdateFailed"), error);
    }
  }

  /**
   * DOM 요소에 스타일 적용 (백업 방법)
   */
  static applyDOMStyles(token, fontFamily, fontSize, processedName) {
    try {
      // 토큰의 DOM 요소 찾기
      const tokenElement = token.element;
      if (tokenElement) {
        // 이름표 관련 DOM 요소 찾기
        const nameplateElements = tokenElement.querySelectorAll('.nameplate, [class*="nameplate"]');
        
        nameplateElements.forEach(element => {
          // CSS 스타일 적용
          element.style.fontFamily = fontFamily;
          element.style.fontSize = `${fontSize}px`;
          element.style.textAlign = 'center';
          
          // HTML 내용 업데이트 (개행 처리)
          if (processedName.includes('<br>')) {
            element.innerHTML = processedName;
          }
        });

        // PIXI 컨테이너 내부의 텍스트 요소도 처리
        const textElements = tokenElement.querySelectorAll('text, [class*="text"]');
        textElements.forEach(element => {
          element.style.fontFamily = fontFamily;
          element.style.fontSize = `${fontSize}px`;
          element.style.textAlign = 'center';
        });
      }
    } catch (error) {
      console.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Log.DomStyleApplyFailed"), error);
    }
  }
}

// Hooks
Hooks.once("init", () => {
  NameplateManager.init();
});

Hooks.once("ready", () => {
  NameplateManager.ready();
});
