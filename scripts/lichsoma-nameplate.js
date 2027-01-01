/**
 * LichSOMA Nameplate Module
 * 토큰의 이름표 폰트와 크기를 변경하고 긴 이름을 개행 처리하는 모듈입니다.
 */

function stripWebfontCssComments(cssText) {
  return String(cssText ?? "").replace(/\/\*[\s\S]*?\*\//g, " ");
}

function extractPreferredWebfontBlock(cssText) {
  const css = stripWebfontCssComments(cssText);
  const marker = css.match(/\.(?:lichsoma-webfont-settings|lichsoma-webfont-family-marker)\s*\{([\s\S]*?)\}/i);
  return marker?.[1] || "";
}

function extractWebfontDeclaration(cssText, propertyName) {
  const css = stripWebfontCssComments(cssText);
  const escaped = String(propertyName).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`${escaped}\\s*:\\s*([^;}{]+)`, "i");
  const preferred = extractPreferredWebfontBlock(css);
  const match = (preferred && preferred.match(pattern)) || css.match(pattern);
  return String(match?.[1] ?? "").replace(/\s*!important\s*$/i, "").trim();
}

function normalizeWebfontFamily(value) {
  let text = String(value ?? "").split(",")[0]?.trim() ?? "";
  while (text.length >= 2) {
    const first = text[0];
    const last = text[text.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) text = text.slice(1, -1).trim();
    else break;
  }
  return text;
}

function quoteWebfontFamily(value) {
  const family = normalizeWebfontFamily(value);
  return family ? `"${family.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"` : "";
}

function normalizeWebfontWeight(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (/^(?:normal|bold|bolder|lighter)$/i.test(text)) return text.toLowerCase();
  if (/^var\(.+\)$/i.test(text)) return text;
  if (/^\d{1,4}$/.test(text)) {
    const numeric = Number(text);
    return numeric >= 1 && numeric <= 1000 ? String(numeric) : "";
  }
  return "";
}

function normalizeWebfontStyle(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (/^(?:normal|italic)$/i.test(text)) return text.toLowerCase();
  if (/^oblique(?:\s+-?(?:\d+(?:\.\d+)?|\.\d+)(?:deg|grad|rad|turn))?$/i.test(text)) return text;
  if (/^var\(.+\)$/i.test(text)) return text;
  return "";
}

function normalizeWebfontVariationSettings(value) {
  const text = String(value ?? "").trim();
  if (!text || /[{};]/.test(text)) return "";
  return text;
}

function extractWebfontPresentation(cssText) {
  return {
    family: normalizeWebfontFamily(extractWebfontDeclaration(cssText, "font-family")),
    weight: normalizeWebfontWeight(extractWebfontDeclaration(cssText, "font-weight")),
    style: normalizeWebfontStyle(extractWebfontDeclaration(cssText, "font-style")),
    variationSettings: normalizeWebfontVariationSettings(extractWebfontDeclaration(cssText, "font-variation-settings"))
  };
}

function buildNameplateWebfontPresentationCSS(profile) {
  const declarations = [];
  if (profile?.family) declarations.push(`font-family: ${quoteWebfontFamily(profile.family)} !important;`);
  if (profile?.weight) declarations.push(`font-weight: ${profile.weight} !important;`);
  if (profile?.style) declarations.push(`font-style: ${profile.style} !important;`);
  if (profile?.variationSettings) declarations.push(`font-variation-settings: ${profile.variationSettings} !important;`);
  if (!declarations.length) return "";

  return `#canvas .token .nameplate,
.token .nameplate,
#board .token .nameplate,
[nameplate],
.token .nameplate text,
#canvas .token .nameplate text,
#board .token .nameplate text,
[nameplate] text,
.lichsoma-nameplate-custom {
  ${declarations.join("\n  ")}
}`;
}

class LichsomaNameplateWebfontCSSEditor extends foundry.applications.api.ApplicationV2 {
  static MODULE_ID = "lichsoma-nameplate";

  static DEFAULT_OPTIONS = {
    id: "lichsoma-nameplate-webfont-css-editor",
    classes: ["lichsoma-nameplate-css-editor"],
    tag: "div",
    window: {
      frame: true,
      positioned: true,
      title: "LICHSOMA_NAMEPLATE.Settings.WebfontCSS.Title",
      resizable: true,
      minimizable: false
    },
    position: {
      width: 800,
      height: 600
    }
  };

  editor = null;
  _resizeObserver = null;

  async _prepareContext(_options) {
    return {
      css: game.settings.get(this.constructor.MODULE_ID, "nameplateWebfontCSS") || "",
      label: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.WebfontCSS.CSSLabel"),
      save: game.i18n.localize("LICHSOMA_NAMEPLATE.Common.Save"),
      cancel: game.i18n.localize("LICHSOMA_NAMEPLATE.Common.Cancel")
    };
  }

  async _renderHTML(context, _options) {
    const form = document.createElement("form");
    form.classList.add("lichsoma-nameplate-css-editor-form");
    form.innerHTML = `
      <div class="form-group lichsoma-nameplate-css-editor-main">
        <label>${context.label}</label>
        <textarea name="css" rows="20" spellcheck="false"></textarea>
      </div>
      <div class="form-group lichsoma-nameplate-css-editor-actions">
        <button type="button" class="save-css">${context.save}</button>
        <button type="button" class="cancel-css">${context.cancel}</button>
      </div>
    `;
    const textarea = form.querySelector('textarea[name="css"]');
    if (textarea) textarea.value = context.css ?? "";
    return form;
  }

  _replaceHTML(result, content, _options) {
    content.replaceChildren(result);
  }

  async _onFirstRender(_context, _options) {
    const form = this.element.querySelector("form.lichsoma-nameplate-css-editor-form");
    const textarea = form?.querySelector('textarea[name="css"]');
    if (!form || !textarea) return;

    const CodeMirrorClass = window.CodeMirror || CONFIG.CM?.CodeMirror;
    if (CodeMirrorClass) {
      const editor = CodeMirrorClass.fromTextArea(textarea, {
        mode: "css",
        theme: "foundry",
        lineNumbers: true,
        indentUnit: 2,
        tabSize: 2,
        lineWrapping: true,
        autofocus: true,
        extraKeys: {
          "Ctrl-S": () => void this._onSave(),
          "Cmd-S": () => void this._onSave()
        }
      });
      this.editor = editor;
      this._resizeObserver = new ResizeObserver(() => setTimeout(() => editor.refresh(), 100));
      this._resizeObserver.observe(this.element);
    }

    form.querySelector(".save-css")?.addEventListener("click", (event) => {
      event.preventDefault();
      void this._onSave();
    });
    form.querySelector(".cancel-css")?.addEventListener("click", (event) => {
      event.preventDefault();
      void this.close();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void this._onSave();
    });
  }

  async _onClose(_options) {
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    if (this.editor) {
      try {
        this.editor.toTextArea();
      } catch (_error) {
        // no-op
      }
      this.editor = null;
    }
  }

  async _onSave() {
    try {
      const css = this.editor?.getValue?.()
        ?? this.element.querySelector('textarea[name="css"]')?.value
        ?? "";
      await game.settings.set(this.constructor.MODULE_ID, "nameplateWebfontCSS", css);
      ui.notifications.info(game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.WebfontCSS.Saved"));
      await this.close();
    } catch (error) {
      console.error("LichSOMA Nameplate | Webfont CSS save failed", error);
      ui.notifications.error(game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.WebfontCSS.SaveFailed"));
    }
  }
}

class NameplateManager {
  static MODULE_ID = "lichsoma-nameplate";
  static WEBFONT_STYLE_ID = "lichsoma-nameplate-webfont-css";
  static _baseWebfontFamily = "";
  static _baseWebfontProfile = { family: "", weight: "", style: "", variationSettings: "" };
  // Keep the original PreciseText under its token. Only postpone draws that
  // PIXI actually visits during this pass, after all token ERASE operations.
  static _pass = null;
  static _labels = new WeakMap();
  static _styles = new WeakMap();
  static _fontSettings = null;

  static _restore(target, entry) {
    if (target.render !== entry.wrapper) return;
    if (entry.own) target.render = entry.original;
    else delete target.render;
  }

  static _detach(token) {
    const entry = this._labels.get(token);
    if (!entry) return;
    entry.detached = true;
    this._restore(entry.label, entry);
    this._labels.delete(token);
  }

  static _resetPass() {
    const pass = this._pass;
    if (!pass) return;
    for (const token of pass.objects.children ?? []) this._detach(token);
    this._restore(pass.objects, pass);
    pass.active = false;
    this._pass = null;
  }

  static _installPass(objects) {
    this._resetPass();
    const pass = { objects, original: objects.render, own: Object.hasOwn(objects, "render"),
      active: true, renderer: null, queue: [] };
    pass.wrapper = function(renderer) {
      // Never carry deferred draws into nested renders, masks or filter targets.
      const outer = pass.renderer;
      const defer = pass.active && outer === null && !this.mask && !this.filters?.length;
      if (!defer) {
        pass.renderer = false;
        try { return pass.original.call(this, renderer); }
        finally { pass.renderer = outer; }
      }
      pass.renderer = renderer;
      try {
        pass.original.call(this, renderer);
        pass.renderer = false;
        for (const entry of pass.queue) {
          const { token, label } = entry;
          if (!entry.detached && pass.active && token.parent === objects && label.parent === token &&
              token.visible && token.renderable && !token.destroyed && !label.destroyed) {
            entry.original.call(label, renderer);
          }
        }
      } finally {
        pass.renderer = null;
        pass.queue.length = 0;
      }
    };
    objects.render = pass.wrapper;
    this._pass = pass;
  }

  static _orderLabel(token, label) {
    const objects = canvas.tokens?.objects;
    if (!game.settings.get(this.MODULE_ID, "nameplateAlwaysOnTop") ||
        !objects?.render || token.parent !== objects || label.parent !== token || !label.render) {
      this._detach(token);
      return;
    }
    if (this._pass?.objects !== objects) this._installPass(objects);
    const pass = this._pass;
    const old = this._labels.get(token);
    if (old?.label === label && old.pass === pass) return;
    this._detach(token);
    const entry = { token, label, pass, original: label.render, own: Object.hasOwn(label, "render") };
    entry.wrapper = function(renderer) {
      if (entry.detached || !pass.active || pass.renderer !== renderer || token.parent !== objects ||
          this.parent !== token || token.mask || token.filters?.length) {
        return entry.original.call(this, renderer);
      }
      if (this.visible && this.renderable && this.worldAlpha > 0) pass.queue.push(entry);
    };
    label.render = entry.wrapper;
    this._labels.set(token, entry);
  }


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
  static _getCanvasTokens() {
    return canvas?.tokens?.placeables ?? [];
  }

  static _isPixiTextLike(obj) {
    if (!obj || typeof obj !== "object") return false;
    if (obj.style === undefined) return false;
    if ("text" in obj) return true;
    const ctorName = String(obj.constructor?.name ?? "").toLowerCase();
    return ctorName.includes("text");
  }

  static _findTextObjectInNameplate(nameplate) {
    if (!nameplate || typeof nameplate !== "object") return null;

    if (this._isPixiTextLike(nameplate)) return nameplate;
    if (this._isPixiTextLike(nameplate.text)) return nameplate.text;
    if (this._isPixiTextLike(nameplate._text)) return nameplate._text;
    if (this._isPixiTextLike(nameplate.label)) return nameplate.label;
    if (this._isPixiTextLike(nameplate._label)) return nameplate._label;

    const children = Array.isArray(nameplate.children) ? nameplate.children : [];
    for (const child of children) {
      if (this._isPixiTextLike(child)) return child;
      const nested = this._findTextObjectInNameplate(child);
      if (nested) return nested;
    }

    // 일부 버전/모듈 조합에서는 nameplate 내부의 비열거 속성에 PreciseText가 들어갈 수 있다.
    try {
      for (const key of Object.keys(nameplate)) {
        const prop = nameplate[key];
        if (this._isPixiTextLike(prop)) return prop;
      }
    } catch (_) {}

    return null;
  }

  static _getNameplate(token) {
    return token?.nameplate ?? token?._nameplate ?? null;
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
    // 기본 네임플레이트 폰트는 웹폰트 CSS 편집기로 관리한다.
    game.settings.registerMenu(this.MODULE_ID, "nameplateWebfontCSSMenu", {
      name: "LICHSOMA_NAMEPLATE.Settings.Font.Name",
      label: "LICHSOMA_NAMEPLATE.Settings.WebfontCSS.EditButton",
      hint: "LICHSOMA_NAMEPLATE.Settings.Font.Hint",
      icon: "fas fa-font",
      type: LichsomaNameplateWebfontCSSEditor,
      restricted: true
    });

    game.settings.register(this.MODULE_ID, "nameplateWebfontCSS", {
      name: "LICHSOMA_NAMEPLATE.Settings.Font.Name",
      hint: "LICHSOMA_NAMEPLATE.Settings.Font.Hint",
      scope: "world",
      config: false,
      type: String,
      default: "",
      onChange: () => {
        this.applyWebfontCSS();
      }
    });

    // 2.0.3 이하의 월드 설정값을 보존한다. 새 UI에는 노출하지 않으며,
    // 웹폰트 CSS가 비어 있을 때만 기존 Additional Fonts 선택을 폴백으로 사용한다.
    game.settings.register(this.MODULE_ID, "nameplateFont", {
      name: "LICHSOMA_NAMEPLATE.Settings.Font.LegacyName",
      hint: "LICHSOMA_NAMEPLATE.Settings.Font.LegacyHint",
      scope: "world",
      config: false,
      type: String,
      default: "default"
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

    // Let SettingsConfig finish saving all fields before it offers a reload.
    game.settings.register(this.MODULE_ID, "nameplateLineBreak", {
      name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.LineBreak.Name"),
      hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.LineBreak.Hint"),
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      requiresReload: true
    });

    game.settings.register(this.MODULE_ID, "nameplateAlwaysOnTop", {
      name: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.AlwaysOnTop.Name"),
      hint: game.i18n.localize("LICHSOMA_NAMEPLATE.Settings.AlwaysOnTop.Hint"),
      scope: "world",
      config: true,
      type: Boolean,
      default: true,
      requiresReload: true
    });

    // Double Cross 3rd 시스템 전용 설정
    if (game.system.id === "dx3rd-fvtt") {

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
  }

  /** 입력된 웹폰트 CSS에서 실제 표시용 폰트 속성을 추출한다. */
  static extractWebfontPresentation(css) {
    return extractWebfontPresentation(css);
  }

  static extractFontFamilyFromCSS(css) {
    return this.extractWebfontPresentation(css).family;
  }

  /** 웹폰트 CSS를 문서에 삽입하고 네임플레이트 폰트를 다시 적용한다. */
  static applyWebfontCSS() {
    let css = "";
    try {
      css = String(game.settings.get(this.MODULE_ID, "nameplateWebfontCSS") ?? "").trim();
    } catch (_error) {
      css = "";
    }

    let style = document.getElementById(this.WEBFONT_STYLE_ID);
    if (!css) {
      style?.remove();
      this._baseWebfontFamily = "";
      this._baseWebfontProfile = { family: "", weight: "", style: "", variationSettings: "" };
      this.applyNameplateStyles();
      return;
    }

    if (!style) {
      style = document.createElement("style");
      style.id = this.WEBFONT_STYLE_ID;
      style.type = "text/css";
      document.head.appendChild(style);
    }
    this._baseWebfontProfile = this.extractWebfontPresentation(css);
    this._baseWebfontFamily = this._baseWebfontProfile.family;
    const presentationCSS = buildNameplateWebfontPresentationCSS(this._baseWebfontProfile);
    style.textContent = [css, presentationCSS].filter((part) => String(part ?? "").trim()).join("\n\n");

    // @font-face 로딩 직후와 document.fonts 완료 후 모두 갱신해 캔버스 텍스트를 재측정한다.
    this.applyNameplateStyles();
    const refresh = () => this.applyNameplateStyles();
    try {
      document.fonts?.ready?.then(refresh).catch(() => {});
    } catch (_error) {}

  }

  /** 기본 네임플레이트의 웹폰트 표시 속성을 반환한다. */
  static getBaseNameplateFontProfile() {
    let profile = this._baseWebfontProfile;
    if (!profile?.family && !profile?.weight && !profile?.style && !profile?.variationSettings) {
      try {
        profile = this.extractWebfontPresentation(game.settings.get(this.MODULE_ID, "nameplateWebfontCSS"));
      } catch (_error) {
        profile = { family: "", weight: "", style: "", variationSettings: "" };
      }
    }
    return profile ?? { family: "", weight: "", style: "", variationSettings: "" };
  }

  /** 웹폰트가 비어 있을 때는 2.0.3 이하의 선택값을 폴백으로 보존한다. */
  static getBaseNameplateFontFamily() {
    const profile = this.getBaseNameplateFontProfile();
    if (profile.family) return `${quoteWebfontFamily(profile.family)}, Arial, sans-serif`;

    try {
      const legacyFont = this._normalizeFontFamilyName(game.settings.get(this.MODULE_ID, "nameplateFont"));
      if (legacyFont && legacyFont !== "default") {
        return `"${legacyFont}", Arial, sans-serif`;
      }
    } catch (_error) {}

    return "Arial, sans-serif";
  }

  /**
   * 준비 완료 시 실행
   */
  static ready() {
    // 저장된 @font-face CSS를 먼저 삽입해 초기 토큰 렌더에도 적용한다.
    this.applyWebfontCSS();
    document.fonts?.addEventListener("loadingdone", event => {
      const family = this._baseWebfontProfile.family;
      if (family && event.fontfaces.some(face => this._normalizeFontFamilyName(face.family) === family))
        this.applyNameplateStyles();
    });

    // 모듈 API 노출 (외부에서 폰트 목록 업데이트 등 호출 가능)
    const module = game.modules.get(this.MODULE_ID);
    if (module) {
      module.api = {
        NameplateManager: this
      };
    }
    Hooks.on("canvasReady", () => this.applyNameplateStyles());
    Hooks.on("canvasTearDown", () => this._resetPass());
    Hooks.on("drawToken", token => this.updateTokenNameplate(token));
    Hooks.on("destroyToken", token => this._detach(token));
    Hooks.on("refreshToken", (token, flags) => {
      if (!flags || flags.refreshNameplate || flags.refresh || flags.redraw ||
          (flags.refreshState && !this._labels.has(token) && game.settings.get(this.MODULE_ID, "nameplateAlwaysOnTop")))
        this.updateTokenNameplate(token);
    });

    if (game.system.id !== "dx3rd-fvtt") return;
    Hooks.on("updateActor", (actor, changes) => {
      if (changes.system?.codeName === undefined && !("system.codeName" in changes)) return;
      for (const token of this._getCanvasTokens()) {
        if (token.actor === actor) this.updateTokenNameplate(token);
      }
    });
    // Combat updates reuse the existing style and only change differing text.
    const refreshCombat = () => {
      if (game.settings.get(this.MODULE_ID, "dx3rdCodeNameDisplayMode") !== "combat") return;
      for (const token of this._getCanvasTokens()) this.updateTokenNameplate(token);
    };
    for (const hook of ["combatStart", "createCombatant", "updateCombatant", "deleteCombatant", "deleteCombat"])
      Hooks.on(hook, refreshCombat);
    Hooks.on("updateCombat", (_combat, changes) => {
      if ("round" in changes || "active" in changes || "started" in changes) refreshCombat();
    });
  }


  /**
   * 폰트 설정 가져오기 (공통 로직)
   */
  static getFontSettings(token) {
    const fontSize = game.settings.get(this.MODULE_ID, "nameplateFontSize");
    const profile = this.getBaseNameplateFontProfile();
    const fontFamily = this.getBaseNameplateFontFamily();

    return {
      fontFamily,
      fontSize,
      fontWeight: profile.weight,
      fontStyle: profile.style,
      fontVariationSettings: profile.variationSettings
    };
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

    this._fontSettings = this.getFontSettings();
    this._getCanvasTokens().forEach(token => {
      this.updateTokenNameplate(token);
    });
  }

  /**
   * 개별 토큰의 이름표 업데이트
   */
  static updateTokenNameplate(token) {
    if (!token) return;

    try {
      const { fontFamily, fontSize, fontWeight, fontStyle, fontVariationSettings } = this._fontSettings ??= this.getFontSettings(token);
      const processedName = this.getTokenNameplateText(token);

      // FoundryVTT의 토큰 이름표 구조에 맞게 스타일 적용
      this.applyNameplateStylesToToken(token, fontFamily, fontSize, processedName, {
        fontWeight,
        fontStyle,
        fontVariationSettings
      });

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
  static applyNameplateStylesToToken(token, fontFamily, fontSize, processedName, presentation = {}) {
    const label = this._getNameplate(token);
    if (!label || label.destroyed || token.destroyed || token.isPreview) return;
    const text = this._findTextObjectInNameplate(label);
    if (!text?.style) return;
    this._orderLabel(token, label);

    // Keep Foundry's stroke, fill and other base metrics. Avoid cloning styles
    // when a combat or actor update only changes the displayed text.
    const previous = this._styles.get(text);
    const same = previous?.applied === text.style;
    if (!same || previous.settings !== this._fontSettings) {
      const base = same ? previous.base : text.style;
      const style = base.clone?.() ?? { ...base };
      Object.assign(style, { fontFamily, fontSize, align: "center", wordWrap: false, breakWords: false });
      for (const key of ["fontWeight", "fontStyle", "fontVariationSettings"]) {
        if (presentation[key]) style[key] = presentation[key];
      }
      this._applyPixiNameplateLineMetrics(style, fontSize);
      text.style = style;
      text.dirty = true;
      this._styles.set(text, { base, applied: text.style, settings: this._fontSettings });
    }
    const value = String(processedName ?? "").replace(/<br>/g, "\n");
    if (text.text !== value) text.text = value;
  }
}

// Hooks
Hooks.once("init", () => {
  NameplateManager.init();
});

Hooks.once("ready", () => {
  NameplateManager.ready();
});
