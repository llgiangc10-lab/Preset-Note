import { oai_settings } from "../../../openai.js";
import { getPresetManager } from "../../../preset-manager.js";
import { saveSettingsDebounced } from "../../../../script.js";

function findPrompt(identifier) {
    if (!oai_settings || !Array.isArray(oai_settings.prompts)) return null;
    return oai_settings.prompts.find((p) => p.identifier === identifier) || null;
}

function getNote(identifier) {
    const prompt = findPrompt(identifier);
    return prompt && typeof prompt.note === "string" ? prompt.note : "";
}

async function saveNote(identifier, text) {
    const prompt = findPrompt(identifier);
    if (!prompt) {
        toastr.error("Không tìm thấy module prompt này trong Preset hiện tại.");
        return;
    }

    const trimmed = text.trim();
    if (trimmed) {
        prompt.note = trimmed;
    } else {
        delete prompt.note;
    }

    // Lưu vào trạng thái hiện tại
    saveSettingsDebounced();

    // Ghi đè trực tiếp vào file JSON của Preset đang chọn
    try {
        const presetManager = getPresetManager("openai");
        const currentPreset = presetManager?.getSelectedPresetName();
        if (presetManager && currentPreset) {
            await presetManager.savePreset(currentPreset);
        }
    } catch (err) {
        console.warn("[Prompt Module Notes] Không thể tự động lưu file preset:", err);
    }

    injectButtons();
}

function openNoteModal(identifier, promptName) {
    $("#pm-note-modal-overlay").remove();

    const currentNote = getNote(identifier);

    const modalHtml = `
        <div id="pm-note-modal-overlay">
            <div id="pm-note-modal">
                <div id="pm-note-modal-header">
                    <span>Note: ${$("<div>").text(promptName).html()}</span>
                    <span id="pm-note-modal-id">ID: ${$("<div>").text(identifier).html()}</span>
                </div>
                <textarea id="pm-note-textarea" placeholder="Nhập ghi chú cho module prompt này..."></textarea>
                <div id="pm-note-modal-actions">
                    <button id="pm-note-delete" class="menu_button">Xóa note</button>
                    <button id="pm-note-cancel" class="menu_button">Đóng</button>
                    <button id="pm-note-save" class="menu_button">Lưu vào Preset</button>
                </div>
            </div>
        </div>
    `;

    $("body").append(modalHtml);
    const $textarea = $("#pm-note-textarea");
    $textarea.val(currentNote).focus();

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

function injectButtons() {
    const list = document.getElementById("completion_prompt_manager_list");
    if (!list) return;

    const items = list.querySelectorAll("li.completion_prompt_manager_prompt");

    items.forEach((item) => {
        const identifier = item.getAttribute("data-pm-identifier");
        if (!identifier) return;

        const nameContainer = item.querySelector(".completion_prompt_manager_prompt_name");
        if (!nameContainer) return;

        let btn = nameContainer.querySelector(".pm-note-btn");
        if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.className = "pm-note-btn";
            btn.textContent = "?";

            btn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                const clone = nameContainer.cloneNode(true);
                clone.querySelectorAll(".pm-note-btn").forEach((el) => el.remove());
                const promptName = clone.textContent.trim() || identifier;
                openNoteModal(identifier, promptName);
            });

            nameContainer.appendChild(btn);
        }

        const noteText = getNote(identifier);
        const hasNote = Boolean(noteText);
        btn.classList.toggle("has-note", hasNote);
        btn.title = hasNote ? noteText : "Thêm ghi chú";
    });
}

jQuery(async () => {
    const observer = new MutationObserver(() => {
        injectButtons();
    });

    const startObserving = () => {
        const target = document.getElementById("completion_prompt_manager_list");
        if (target) {
            observer.observe(target, { childList: true, subtree: true });
            injectButtons();
        } else {
            setTimeout(startObserving, 1000);
        }
    };

    startObserving();
});
