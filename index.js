import { extension_settings } from "../../../extensions.js";
import { oai_settings } from "../../../openai.js";
import { getPresetManager } from "../../../preset-manager.js";
import { eventSource, event_types, saveSettingsDebounced } from "../../../../script.js";

const MODULE_NAME = "prompt_module_notes";

const DEFAULT_SETTINGS = {
    enabled: true,
    hideEmpty: false,
    autoSavePreset: true,
};

let injectTimer = null;

function scheduleInject() {
    if (injectTimer) clearTimeout(injectTimer);
    injectTimer = setTimeout(() => {
        injectTimer = null;
        injectButtons();
    }, 80);
}

function blockDrawerClose(element) {
    ["mousedown", "mouseup", "pointerdown", "touchstart", "click"].forEach((evt) => {
        element.addEventListener(evt, (e) => {
            e.stopPropagation();
        });
    });
}

function getSettings() {
    if (!extension_settings[MODULE_NAME]) {
        extension_settings[MODULE_NAME] = { ...DEFAULT_SETTINGS };
    }
    for (const [key, val] of Object.entries(DEFAULT_SETTINGS)) {
        if (extension_settings[MODULE_NAME][key] === undefined) {
            extension_settings[MODULE_NAME][key] = val;
        }
    }
    return extension_settings[MODULE_NAME];
}

// Lấy mảng prompts đang chạy thực tế
function getActivePrompts() {
    const ctxPrompts = window.SillyTavern?.getContext?.()?.chatCompletionSettings?.prompts;
    if (Array.isArray(ctxPrompts)) return ctxPrompts;
    if (Array.isArray(oai_settings?.prompts)) return oai_settings.prompts;
    return [];
}

function findPrompt(identifier) {
    return getActivePrompts().find((p) => p.identifier === identifier) || null;
}

function getNote(identifier) {
    const prompt = findPrompt(identifier);
    return prompt && typeof prompt.note === "string" ? prompt.note : "";
}

async function persistToPreset() {
    saveSettingsDebounced();
    if (!getSettings().autoSavePreset) return;

    try {
        const presetManager = getPresetManager("openai");
        const currentPreset = presetManager?.getSelectedPresetName();
        if (!presetManager || !currentPreset) return;

        // Lấy object JSON hiện tại của Preset và đồng bộ trường note vào đó
        const presetData = presetManager.getCompletionPresetByName?.(currentPreset);
        const activePrompts = getActivePrompts();

        if (presetData && Array.isArray(presetData.prompts)) {
            const noteMap = new Map();
            activePrompts.forEach((p) => {
                if (p.identifier && typeof p.note === "string" && p.note.trim()) {
                    noteMap.set(p.identifier, p.note);
                }
            });

            presetData.prompts.forEach((p) => {
                if (noteMap.has(p.identifier)) {
                    p.note = noteMap.get(p.identifier);
                } else {
                    delete p.note;
                }
            });

            await presetManager.savePreset(currentPreset, presetData);
        } else {
            await presetManager.savePreset(currentPreset, oai_settings);
        }
    } catch (err) {
        console.warn("[Prompt Module Notes] Failed to auto-save preset:", err);
        toastr.warning("Note saved in session, but failed to write to Preset JSON.");
    }
}

async function saveNote(identifier, text) {
    const prompt = findPrompt(identifier);
    if (!prompt) {
        toastr.error(`Prompt module "${identifier}" not found in active preset.`);
        return;
    }

    const trimmed = text.trim();
    if (trimmed) {
        prompt.note = trimmed;
    } else {
        delete prompt.note;
    }

    await persistToPreset();
    injectButtons();
    toastr.success(trimmed ? "Note saved!" : "Note deleted!");
}

function closePopover() {
    $("#pm-note-popover").remove();
    $(document).off("mousedown.pmPopover touchstart.pmPopover pointerdown.pmPopover");
    $(window).off("resize.pmPopover");
}

function openPopover(anchorBtn, identifier, promptName) {
    const existing = document.getElementById("pm-note-popover");
    if (existing && existing.dataset.identifier === identifier) {
        closePopover();
        return;
    }
    closePopover();

    const noteText = getNote(identifier);
    const popover = document.createElement("div");
    popover.id = "pm-note-popover";
    popover.dataset.identifier = identifier;
    blockDrawerClose(popover);

    const body = document.createElement("div");
    body.className = "pm-popover-body" + (noteText ? "" : " pm-popover-empty");
    body.textContent = noteText || "No note yet.";

    const footer = document.createElement("div");
    footer.className = "pm-popover-footer";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "pm-popover-edit-btn";
    editBtn.title = "Edit note";
    editBtn.innerHTML = `<i class="fa-solid fa-pen"></i>`;
    editBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        closePopover();
        openEditModal(identifier, promptName);
    });

    footer.appendChild(editBtn);
    popover.appendChild(body);
    popover.appendChild(footer);
    document.body.appendChild(popover);

    const rect = anchorBtn.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const margin = 12;

    let top = rect.bottom + 8;
    if (top + popRect.height > window.innerHeight - margin) {
        top = Math.max(margin, rect.top - popRect.height - 8);
    }

    let left = rect.left - popRect.width / 2 + rect.width / 2;
    if (left < margin) left = margin;
    if (left + popRect.width > window.innerWidth - margin) {
        left = window.innerWidth - popRect.width - margin;
    }

    popover.style.top = `${top}px`;
    popover.style.left = `${left}px`;

    setTimeout(() => {
        $(document).on("mousedown.pmPopover touchstart.pmPopover pointerdown.pmPopover", (e) => {
            if (!$(e.target).closest("#pm-note-popover, .pm-note-btn").length) {
                closePopover();
            }
        });
        $(window).on("resize.pmPopover", closePopover);
    }, 0);
}

function openEditModal(identifier, promptName) {
    $("#pm-note-modal-overlay").remove();

    const currentNote = getNote(identifier);

    const modalHtml = `
        <div id="pm-note-modal-overlay">
            <div id="pm-note-modal">
                <div id="pm-note-modal-header">
                    <span>Note: ${$("<div>").text(promptName).html()}</span>
                    <span id="pm-note-modal-id">ID: ${$("<div>").text(identifier).html()}</span>
                </div>
                <textarea id="pm-note-textarea" placeholder="Write a note for this prompt module..."></textarea>
                <div id="pm-note-modal-actions">
                    <button id="pm-note-delete" class="menu_button">Delete</button>
                    <button id="pm-note-cancel" class="menu_button">Cancel</button>
                    <button id="pm-note-save" class="menu_button">Save</button>
                </div>
            </div>
        </div>
    `;

    $("body").append(modalHtml);

    const overlayEl = document.getElementById("pm-note-modal-overlay");
    blockDrawerClose(overlayEl);

    const $textarea = $("#pm-note-textarea");
    $textarea.val(currentNote);

    const close = () => $("#pm-note-modal-overlay").remove();

    $("#pm-note-cancel").on("click", close);
    $("#pm-note-modal-overlay").on("click", function (e) {
        if (e.target === this) close();
    });

    $("#pm-note-save").on("click", async () => {
        await saveNote(identifier, $textarea.val());
        close();
    });

    $("#pm-note-delete").on("click", async () => {
        await saveNote(identifier, "");
        close();
    });
}

function removeAllButtons() {
    closePopover();
    document.querySelectorAll(".pm-note-btn").forEach((el) => el.remove());
}

function injectButtons() {
    const settings = getSettings();
    if (!settings.enabled) {
        removeAllButtons();
        return;
    }

    const list = document.getElementById("completion_prompt_manager_list");
    if (!list) return;

    const items = list.querySelectorAll("li.completion_prompt_manager_prompt");

    items.forEach((item) => {
        const identifier = item.getAttribute("data-pm-identifier");
        if (!identifier) return;

        const nameContainer = item.querySelector(".completion_prompt_manager_prompt_name");
        if (!nameContainer) return;

        const noteText = getNote(identifier);
        const hasNote = Boolean(noteText);
        let btn = nameContainer.querySelector(".pm-note-btn");

        if (settings.hideEmpty && !hasNote) {
            if (btn) btn.remove();
            return;
        }

        if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pm-note-btn";
            btn.textContent = "?";

            blockDrawerClose(btn);
            btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const clone = nameContainer.cloneNode(true);
                clone.querySelectorAll(".pm-note-btn").forEach((el) => el.remove());
                const promptName = clone.textContent.trim() || identifier;
                openPopover(btn, identifier, promptName);
            });

            nameContainer.appendChild(btn);
        }

        btn.classList.toggle("has-note", hasNote);
        btn.title = hasNote ? "View note" : "Add note";
    });
}

function addSettingsUI() {
    const settings = getSettings();

    const html = `
        <div class="pm-notes-settings">
            <div class="inline-drawer">
                <div class="inline-drawer-toggle inline-drawer-header">
                    <b>Prompt Module Notes</b>
                    <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
                </div>
                <div class="inline-drawer-content">
                    <label class="checkbox_label pm-settings-row" for="pm-enable-toggle">
                        <span>Enable Prompt Module Notes</span>
                        <input type="checkbox" id="pm-enable-toggle" ${settings.enabled ? "checked" : ""} />
                    </label>
                    <label class="checkbox_label pm-settings-row" for="pm-hide-empty-toggle">
                        <span>Hide empty "?" icons (Read-only mode)</span>
                        <input type="checkbox" id="pm-hide-empty-toggle" ${settings.hideEmpty ? "checked" : ""} />
                    </label>
                    <label class="checkbox_label pm-settings-row" for="pm-autosave-toggle">
                        <span>Auto-save notes to Preset JSON</span>
                        <input type="checkbox" id="pm-autosave-toggle" ${settings.autoSavePreset ? "checked" : ""} />
                    </label>
                    <div class="pm-settings-actions">
                        <button id="pm-export-notes" class="menu_button">Export Notes</button>
                        <button id="pm-import-notes" class="menu_button">Import Notes</button>
                        <button id="pm-clear-notes" class="menu_button">Clear All</button>
                        <input type="file" id="pm-import-file" accept=".json" style="display: none;" />
                    </div>
                </div>
            </div>
        </div>
    `;

    $("#extensions_settings2").append(html);

    $("#pm-enable-toggle").on("change", function () {
        getSettings().enabled = this.checked;
        saveSettingsDebounced();
        injectButtons();
    });

    $("#pm-hide-empty-toggle").on("change", function () {
        getSettings().hideEmpty = this.checked;
        saveSettingsDebounced();
        injectButtons();
    });

    $("#pm-autosave-toggle").on("change", function () {
        getSettings().autoSavePreset = this.checked;
        saveSettingsDebounced();
    });

    $("#pm-export-notes").on("click", () => {
        const prompts = getActivePrompts();
        const map = {};
        prompts.forEach((p) => {
            if (p.identifier && typeof p.note === "string" && p.note.trim()) {
                map[p.identifier] = p.note;
            }
        });
        const blob = new Blob([JSON.stringify(map, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "preset-module-notes.json";
        a.click();
        URL.revokeObjectURL(url);
    });

    $("#pm-import-notes").on("click", () => $("#pm-import-file").click());

    $("#pm-import-file").on("change", function (e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const parsed = JSON.parse(ev.target.result);
                if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
                    toastr.error("Invalid JSON format.");
                    return;
                }
                let count = 0;
                getActivePrompts().forEach((p) => {
                    if (p.identifier && typeof parsed[p.identifier] === "string") {
                        p.note = parsed[p.identifier].trim();
                        count++;
                    }
                });
                await persistToPreset();
                injectButtons();
                toastr.success(`Imported notes for ${count} module(s).`);
            } catch (err) {
                toastr.error("Failed to parse JSON: " + err.message);
            }
        };
        reader.readAsText(file);
        $(this).val("");
    });

    $("#pm-clear-notes").on("click", async () => {
        if (!confirm("Clear all notes in the current preset?")) return;
        getActivePrompts().forEach((p) => {
            delete p.note;
        });
        await persistToPreset();
        injectButtons();
        toastr.success("Cleared all notes in the current preset.");
    });
}

jQuery(async () => {
    getSettings();
    addSettingsUI();

    const observer = new MutationObserver(() => {
        scheduleInject();
    });

    const startObserving = () => {
        const container =
            document.getElementById("completion_prompt_manager") ||
            document.getElementById("openai_settings");

        if (container) {
            observer.observe(container, { childList: true, subtree: true });
            scheduleInject();
        } else {
            setTimeout(startObserving, 500);
        }
    };

    startObserving();

    if (eventSource && event_types) {
        if (event_types.APP_READY) eventSource.on(event_types.APP_READY, scheduleInject);
        if (event_types.OAI_PRESET_CHANGED_AFTER) eventSource.on(event_types.OAI_PRESET_CHANGED_AFTER, scheduleInject);
        if (event_types.SETTINGS_UPDATED) eventSource.on(event_types.SETTINGS_UPDATED, scheduleInject);
    }

    setTimeout(scheduleInject, 1000);
    setTimeout(scheduleInject, 2500);
});
