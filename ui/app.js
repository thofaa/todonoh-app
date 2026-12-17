(() => {
    "use strict";

    const MAX_PACK_TITLE = 60;
    const MAX_ITEM_DESC = 250;
    const MAX_ITEM_DETAIL = 4000;
    const LAST_PACK_KEY = "todonoh.lastPack";

    const ICONS = {
        menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
        plus: '<path d="M12 5v14M5 12h14"/>',
        close: '<path d="M18 6 6 18M6 6l12 12"/>',
        pencil:
            '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
        trash:
            '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>',
        check: '<path d="m20 6-11 11-5-5"/>',
        more: '<path d="M12 5h.01M12 12h.01M12 19h.01" stroke-width="3"/>',
        chevron: '<path d="m6 9 6 6 6-6"/>',
        star: '<path d="M12 3.4l2.65 5.37 5.93.86-4.29 4.18 1.01 5.9L12 16.93l-5.3 2.78 1.01-5.9L3.42 9.63l5.93-.86L12 3.4z"/>',
    };

    function svg(name) {
        return `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;
    }

    function icon(name) {
        const span = document.createElement("span");
        span.className = "icon icon-" + name;
        span.innerHTML = svg(name);
        return span;
    }

    function h(tag, props, ...children) {
        const node = document.createElement(tag);
        if (props) {
            for (const [key, value] of Object.entries(props)) {
                if (value === undefined || value === null || value === false) {
                    continue;
                }
                if (key === "class") {
                    node.className = value;
                } else if (key === "text") {
                    node.textContent = value;
                } else if (key === "value") {
                    node.value = value;
                } else if (key.startsWith("on") && typeof value === "function") {
                    node.addEventListener(key.slice(2), value);
                } else {
                    node.setAttribute(key, value === true ? "" : String(value));
                }
            }
        }
        for (const child of children.flat()) {
            if (child === null || child === undefined || child === false) {
                continue;
            }
            node.append(
                child instanceof Node ? child : document.createTextNode(String(child)),
            );
        }
        return node;
    }

    function iconButton(name, label, onClick, extraClass) {
        const button = h(
            "button",
            {
                class: "icon-btn" + (extraClass ? ` ${extraClass}` : ""),
                type: "button",
                "aria-label": label,
            },
            icon(name),
        );
        button.addEventListener("click", onClick);
        return button;
    }

    const dom = {
        sidebar: document.getElementById("sidebar"),
        sidebarToggle: document.getElementById("sidebar-toggle"),
        sidebarRail: document.getElementById("sidebar-rail"),
        sidebarClose: document.getElementById("sidebar-close"),
        scrim: document.getElementById("scrim"),
        itemMenu: document.getElementById("item-menu"),
        itemMenuDetail: document.getElementById("item-menu-detail"),
        itemMenuStar: document.getElementById("item-menu-star"),
        packMenu: document.getElementById("pack-menu"),
        packMenuStar: document.getElementById("pack-menu-star"),
        packTitleStar: document.getElementById("pack-title-star"),
        packList: document.getElementById("pack-list"),
        packScroll: document.getElementById("pack-scroll"),
        packEmpty: document.getElementById("pack-empty"),
        packForm: document.getElementById("pack-form"),
        packInput: document.getElementById("pack-input"),
        packTitle: document.getElementById("pack-title"),
        progress: document.getElementById("progress"),
        progressLabel: document.getElementById("progress-label"),
        progressBar: document.getElementById("progress-bar"),
        contentLoading: document.getElementById("content-loading"),
        contentError: document.getElementById("content-error"),
        errorText: document.getElementById("error-text"),
        retry: document.getElementById("retry"),
        contentEmpty: document.getElementById("content-empty"),
        emptyTitle: document.getElementById("empty-title"),
        emptyCopy: document.getElementById("empty-copy"),
        emptyAction: document.getElementById("empty-action"),
        contentBoard: document.getElementById("content-board"),
        boardBadge: document.getElementById("board-badge"),
        itemList: document.getElementById("item-list"),
        itemScroll: document.getElementById("item-scroll"),
        itemEmpty: document.getElementById("item-empty"),
        itemForm: document.getElementById("item-form"),
        itemInput: document.getElementById("item-input"),
        toast: document.getElementById("toast"),
    };

    const invoke = window.__TAURI__?.core?.invoke;

    const state = {
        packs: [],
        currentId: null,
        items: [],
        editingPackId: null,
        editingItemId: null,
        editingDetailId: null,
        expandedDetails: new Set(),
        menuItemId: null,
        menuPackId: null,
        confirm: null,
        loadToken: 0,
    };

    const currentPack = () =>
        state.packs.find((pack) => pack.id === state.currentId) ?? null;

    /* ---------- feedback ---------- */

    let toastTimer = 0;

    function toast(message, kind = "info") {
        dom.toast.textContent = message;
        dom.toast.className = kind === "error" ? "toast error" : "toast";
        dom.toast.hidden = false;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            dom.toast.hidden = true;
        }, 3200);
    }

    function errorText(error) {
        if (typeof error === "string" && error.trim()) {
            return error;
        }
        if (error && typeof error.message === "string" && error.message.trim()) {
            return error.message;
        }
        return "Something went wrong. Please try again.";
    }

    function showError(message) {
        dom.contentLoading.hidden = true;
        dom.contentBoard.hidden = true;
        dom.contentEmpty.hidden = true;
        dom.contentError.hidden = false;
        dom.errorText.textContent = message;
    }

    /* ---------- persistence of the selected pack ---------- */

    function readLastPack() {
        try {
            const id = Number(localStorage.getItem(LAST_PACK_KEY));
            return Number.isFinite(id) && id > 0 ? id : null;
        } catch {
            return null;
        }
    }

    function saveLastPack(id) {
        try {
            localStorage.setItem(LAST_PACK_KEY, String(id));
        } catch {
            // shortcut: selection memory only, harmless when storage is blocked
        }
    }

    /* ---------- rendering ---------- */

    function updateCounters() {
        const pack = currentPack();
        if (!pack) {
            dom.progress.hidden = true;
            dom.boardBadge.textContent = "empty";
            return;
        }
        const total = state.items.length;
        const done = state.items.filter((item) => item.checked).length;
        dom.progress.hidden = total === 0;
        dom.progressLabel.textContent = `${done}/${total} done`;
        dom.progressBar.style.width =
            total === 0 ? "0%" : `${Math.round((done / total) * 100)}%`;
        dom.boardBadge.textContent =
            total === 0 ? "empty" : `${total - done} left`;
    }

    function renderHeader() {
        const pack = currentPack();
        if (!pack) {
            dom.packTitle.textContent = "TODONOH";
            dom.packTitleStar.hidden = true;
            dom.progress.hidden = true;
            return;
        }
        dom.packTitle.textContent = pack.title;
        dom.packTitleStar.hidden = !pack.starred;
        updateCounters();
    }

    function renderPacks() {
        dom.packList.replaceChildren();
        dom.packEmpty.hidden = state.packs.length > 0;

        for (const pack of state.packs) {
            const row = h("li", {
                class:
                    "pack-row" +
                    (pack.id === state.currentId ? " is-current" : "") +
                    (pack.starred ? " is-starred" : ""),
            });

            if (
                state.confirm &&
                state.confirm.type === "pack" &&
                state.confirm.id === pack.id
            ) {
                row.append(
                    h(
                        "span",
                        { class: "pack-open" },
                        pack.starred
                            ? h(
                                  "span",
                                  {
                                      class: "pack-star",
                                      role: "img",
                                      "aria-label": "Starred",
                                  },
                                  icon("star"),
                              )
                            : null,
                        h("span", { class: "pack-name", text: pack.title }),
                    ),
                    h(
                        "div",
                        { class: "confirm-group" },
                        h("span", { class: "confirm-label", text: "Delete?" }),
                        h("button", {
                            class: "confirm-btn danger",
                            type: "button",
                            text: "Yes",
                            onclick: () => deletePack(pack),
                        }),
                        h("button", {
                            class: "confirm-btn",
                            type: "button",
                            text: "Keep",
                            "data-confirm-cancel": "",
                            onclick: cancelConfirm,
                        }),
                    ),
                );
                dom.packList.append(row);
                continue;
            }

            if (state.editingPackId === pack.id) {
                const input = h("input", {
                    class: "inline-edit",
                    maxlength: String(MAX_PACK_TITLE),
                    "aria-label": "Pack name",
                });
                input.value = pack.title;
                const save = () => renamePack(pack, input.value);
                input.addEventListener("keydown", (event) => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        save();
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        cancelEdit();
                    }
                });
                row.append(
                    input,
                    iconButton("check", "Save pack name", save),
                    iconButton("close", "Cancel rename", cancelEdit),
                );
                dom.packList.append(row);
                input.focus();
                input.select();
                continue;
            }

            const open = h(
                "button",
                {
                    class: "pack-open",
                    type: "button",
                    "aria-current":
                        pack.id === state.currentId ? "true" : "false",
                },
                pack.starred
                    ? h(
                          "span",
                          {
                              class: "pack-star",
                              role: "img",
                              "aria-label": "Starred",
                          },
                          icon("star"),
                      )
                    : null,
                h("span", { class: "pack-name", text: pack.title }),
                h("span", { class: "pack-count", text: String(pack.count) }),
            );
            open.addEventListener("click", () => selectPack(pack.id));

            const menuButton = h(
                "button",
                {
                    class: "icon-btn pack-menu-btn",
                    type: "button",
                    "aria-label": `Actions for pack ${pack.title}`,
                    "aria-haspopup": "menu",
                    "aria-expanded": "false",
                    "data-pack-menu": String(pack.id),
                },
                icon("more"),
            );
            menuButton.addEventListener("click", (event) => {
                event.stopPropagation();
                openPackMenu(pack, menuButton);
            });

            row.append(open, menuButton);
            dom.packList.append(row);
        }

        if (state.confirm && state.confirm.type === "pack") {
            requestAnimationFrame(() => {
                document.querySelector("[data-confirm-cancel]")?.focus();
            });
        }
    }

    function renderItems() {
        dom.itemList.replaceChildren();
        dom.itemEmpty.hidden = state.items.length > 0;

        for (const item of state.items) {
            const row = h("li", {
                class:
                    "item-row" +
                    (item.checked ? " is-done" : "") +
                    (item.starred ? " is-starred" : ""),
                "data-item-id": String(item.id),
            });

            const check = h("button", {
                class: "check",
                type: "button",
                role: "checkbox",
                "aria-checked": item.checked ? "true" : "false",
                "aria-label":
                    (item.checked ? "Mark as not done: " : "Mark as done: ") +
                    item.desc,
            });
            check.append(icon("check"));
            check.addEventListener("click", () => toggleItem(item, row, check));
            row.append(check);

            const main = h("div", { class: "item-main" });
            let actions = null;
            let textInput = null;

            if (state.editingItemId === item.id) {
                textInput = h("input", {
                    class: "inline-edit",
                    maxlength: String(MAX_ITEM_DESC),
                    "aria-label": "Note text",
                });
                textInput.value = item.desc;
                const save = () => renameItem(item, textInput.value);
                textInput.addEventListener("keydown", (event) => {
                    if (event.key === "Enter") {
                        event.preventDefault();
                        save();
                    } else if (event.key === "Escape") {
                        event.preventDefault();
                        cancelEdit();
                    }
                });
                main.append(textInput);
                actions = h(
                    "div",
                    { class: "item-actions" },
                    iconButton("check", "Save note", save),
                    iconButton("close", "Cancel editing", cancelEdit),
                );
            } else {
                main.append(
                    h(
                        "div",
                        { class: "item-title" },
                        item.starred
                            ? h(
                                  "span",
                                  {
                                      class: "note-star",
                                      role: "img",
                                      "aria-label": "Starred",
                                  },
                                  icon("star"),
                              )
                            : null,
                        h("p", { class: "item-text", text: item.desc }),
                    ),
                );
            }

            if (state.editingDetailId === item.id) {
                main.append(detailEditor(item));
            } else if (item.detail) {
                main.append(detailBlock(item));
            }

            row.append(main);

            if (!actions) {
                if (
                    state.confirm &&
                    state.confirm.type === "item" &&
                    state.confirm.id === item.id
                ) {
                    actions = h(
                        "div",
                        { class: "item-actions" },
                        h("button", {
                            class: "confirm-btn danger",
                            type: "button",
                            text: "Delete",
                            onclick: () => deleteItem(item),
                        }),
                        h("button", {
                            class: "confirm-btn",
                            type: "button",
                            text: "Keep",
                            "data-confirm-cancel": "",
                            onclick: cancelConfirm,
                        }),
                    );
                } else {
                    const menuButton = h(
                        "button",
                        {
                            class: "icon-btn item-menu-btn",
                            type: "button",
                            "aria-label": `Actions for ${item.desc}`,
                            "aria-haspopup": "menu",
                            "aria-expanded": "false",
                            "data-item-menu": String(item.id),
                        },
                        icon("more"),
                    );
                    menuButton.addEventListener("click", (event) => {
                        event.stopPropagation();
                        openItemMenu(item, menuButton);
                    });
                    actions = h(
                        "div",
                        { class: "item-actions" },
                        menuButton,
                    );
                }
            }

            row.append(actions);
            dom.itemList.append(row);

            if (textInput) {
                requestAnimationFrame(() => {
                    textInput.focus();
                    textInput.setSelectionRange(
                        textInput.value.length,
                        textInput.value.length,
                    );
                });
            }
        }

        if (state.confirm && state.confirm.type === "item") {
            requestAnimationFrame(() => {
                document.querySelector("[data-confirm-cancel]")?.focus();
            });
        }
    }

    function detailBlock(item) {
        const isOpen = state.expandedDetails.has(item.id);
        const block = h("div", {
            class: "item-detail" + (isOpen ? " is-open" : ""),
            "data-detail-id": String(item.id),
        });
        block.append(h("p", { class: "detail-text", text: item.detail }));

        const toggle = h(
            "button",
            {
                class: "detail-toggle",
                type: "button",
                "aria-expanded": isOpen ? "true" : "false",
                "aria-label": isOpen
                    ? "Collapse extra note"
                    : "Expand extra note",
            },
            icon("chevron"),
        );
        toggle.addEventListener("click", (event) => {
            event.stopPropagation();
            if (state.expandedDetails.has(item.id)) {
                state.expandedDetails.delete(item.id);
            } else {
                state.expandedDetails.add(item.id);
            }
            renderItems();
        });
        block.append(toggle);
        return block;
    }

    function detailEditor(item) {
        const wrap = h("div", { class: "detail-edit-wrap" });
        const area = h("textarea", {
            class: "detail-edit",
            maxlength: String(MAX_ITEM_DETAIL),
            rows: "3",
            "aria-label": "Extra note",
        });
        area.value = item.detail;
        const save = () => saveItemDetail(item, area.value);
        area.addEventListener("keydown", (event) => {
            if (event.key === "Escape") {
                event.preventDefault();
                cancelDetailEdit();
            } else if (
                event.key === "Enter" &&
                (event.ctrlKey || event.metaKey)
            ) {
                event.preventDefault();
                save();
            }
        });
        wrap.append(
            area,
            h(
                "div",
                { class: "detail-edit-actions" },
                h("button", {
                    class: "mini-btn primary",
                    type: "button",
                    text: "Save",
                    onclick: save,
                }),
                h("button", {
                    class: "mini-btn",
                    type: "button",
                    text: "Cancel",
                    onclick: cancelDetailEdit,
                }),
                h("span", { class: "detail-hint", text: "Ctrl+Enter" }),
            ),
        );
        requestAnimationFrame(() => {
            area.focus();
            area.setSelectionRange(area.value.length, area.value.length);
        });
        return wrap;
    }

    function placeMenu(menu, anchor) {
        menu.hidden = false;
        anchor.setAttribute("aria-expanded", "true");

        const rect = anchor.getBoundingClientRect();
        const menuRect = menu.getBoundingClientRect();
        const margin = 8;
        const left = Math.max(
            margin,
            Math.min(
                rect.right - menuRect.width,
                window.innerWidth - menuRect.width - margin,
            ),
        );
        let top = rect.bottom + 6;
        if (top + menuRect.height > window.innerHeight - margin) {
            top = rect.top - menuRect.height - 6;
        }
        menu.style.left = `${left}px`;
        menu.style.top = `${Math.max(margin, top)}px`;
        menu.querySelector('[role="menuitem"]')?.focus();
    }

    function openItemMenu(item, anchor) {
        if (state.menuItemId === item.id) {
            closeItemMenu();
            return;
        }
        closeItemMenu();
        closePackMenu();
        state.menuItemId = item.id;
        dom.itemMenuStar.textContent = item.starred ? "Unstar note" : "Star note";
        dom.itemMenuDetail.textContent = item.detail
            ? "Edit note below"
            : "Add note below";
        placeMenu(dom.itemMenu, anchor);
    }

    function closeItemMenu(refocus = false) {
        if (state.menuItemId === null) {
            return;
        }
        const id = state.menuItemId;
        document
            .querySelector(`[data-item-menu="${id}"]`)
            ?.setAttribute("aria-expanded", "false");
        state.menuItemId = null;
        dom.itemMenu.hidden = true;
        if (refocus) {
            document.querySelector(`[data-item-menu="${id}"]`)?.focus();
        }
    }

    function openPackMenu(pack, anchor) {
        if (state.menuPackId === pack.id) {
            closePackMenu();
            return;
        }
        closePackMenu();
        closeItemMenu();
        state.menuPackId = pack.id;
        dom.packMenuStar.textContent = pack.starred ? "Unstar pack" : "Star pack";
        cancelSidebarClose();
        placeMenu(dom.packMenu, anchor);
    }

    function closePackMenu(refocus = false) {
        if (state.menuPackId === null) {
            return;
        }
        const id = state.menuPackId;
        document
            .querySelector(`[data-pack-menu="${id}"]`)
            ?.setAttribute("aria-expanded", "false");
        state.menuPackId = null;
        dom.packMenu.hidden = true;
        if (refocus) {
            document.querySelector(`[data-pack-menu="${id}"]`)?.focus();
        }
    }

    async function toggleItemStar(item) {
        const starred = !item.starred;
        try {
            await invoke("set_item_starred", { id: item.id, starred });
            item.starred = starred;
            renderItems();
            toast(starred ? "Note starred." : "Star removed from note.");
        } catch (error) {
            toast(errorText(error), "error");
        }
    }

    async function saveItemDetail(item, rawDetail) {
        const detail = rawDetail.trim();
        if (detail === item.detail) {
            cancelDetailEdit();
            return;
        }
        try {
            await invoke("set_item_detail", { id: item.id, detail });
            item.detail = detail;
            state.editingDetailId = null;
            // Start collapsed; hovering or the chevron expands it.
            state.expandedDetails.delete(item.id);
            renderItems();
            toast(detail ? "Extra note saved." : "Extra note removed.");
        } catch (error) {
            toast(errorText(error), "error");
        }
    }

    function cancelDetailEdit() {
        state.editingDetailId = null;
        renderItems();
    }

    function renderBoard() {
        const pack = currentPack();
        dom.contentLoading.hidden = true;
        dom.contentError.hidden = true;

        if (!pack) {
            dom.contentBoard.hidden = true;
            dom.contentEmpty.hidden = false;
            const hasPacks = state.packs.length > 0;
            dom.emptyTitle.textContent = hasPacks
                ? "Pick a pack to begin"
                : "Start with a pack";
            dom.emptyCopy.textContent = hasPacks
                ? "Choose a pack on the left, or open the pack menu in a small window."
                : "Packs keep your notes grouped — one for work, one for home, one for the ideas you don't want to lose.";
            dom.emptyAction.textContent = hasPacks
                ? "Open first pack"
                : "Create a pack";
            return;
        }

        dom.contentEmpty.hidden = true;
        dom.contentBoard.hidden = false;
        renderItems();
        updateCounters();
    }

    function renderAll() {
        closeItemMenu();
        closePackMenu();
        renderPacks();
        renderHeader();
        renderBoard();
    }

    /* ---------- actions ---------- */

    function cancelEdit() {
        state.editingPackId = null;
        state.editingItemId = null;
        state.editingDetailId = null;
        renderAll();
    }

    function cancelConfirm() {
        state.confirm = null;
        renderAll();
    }

    async function selectPack(id) {
        const token = ++state.loadToken;
        state.currentId = id;
        state.items = [];
        state.editingItemId = null;
        state.editingDetailId = null;
        state.editingPackId = null;
        state.expandedDetails.clear();
        state.confirm = null;
        renderAll();

        try {
            const items = await invoke("list_items", { packId: id });
            if (token !== state.loadToken) {
                return;
            }
            state.items = items;
            saveLastPack(id);
            renderAll();
            dom.itemScroll.scrollTop = 0;
            closeSidebar();
        } catch (error) {
            if (token !== state.loadToken) {
                return;
            }
            toast(errorText(error), "error");
            state.currentId = null;
            renderAll();
        }
    }

    async function addPack(title) {
        if (!title) {
            toast("Give your pack a name first.", "error");
            dom.packInput.focus();
            return;
        }
        setFormBusy(dom.packForm, true);
        try {
            const pack = await invoke("add_pack", { title });
            state.packs.push(pack);
            dom.packInput.value = "";
            await selectPack(pack.id);
            dom.itemInput.focus();
            toast("Pack created.");
        } catch (error) {
            toast(errorText(error), "error");
        } finally {
            setFormBusy(dom.packForm, false);
        }
    }

    async function renamePack(pack, rawTitle) {
        const title = rawTitle.trim();
        if (!title) {
            toast("Pack name cannot be empty.", "error");
            return;
        }
        if (title === pack.title) {
            cancelEdit();
            return;
        }
        try {
            await invoke("rename_pack", { id: pack.id, title });
            state.packs = state.packs.map((entry) =>
                entry.id === pack.id ? { ...entry, title } : entry,
            );
            state.editingPackId = null;
            renderAll();
            toast("Pack renamed.");
        } catch (error) {
            toast(errorText(error), "error");
        }
    }

    async function togglePackStar(pack) {
        const starred = !pack.starred;
        try {
            await invoke("set_pack_starred", { id: pack.id, starred });
            state.packs = state.packs.map((entry) =>
                entry.id === pack.id ? { ...entry, starred } : entry,
            );
            renderAll();
            toast(
                starred
                    ? `Starred “${pack.title}”.`
                    : `Star removed from “${pack.title}”.`,
            );
        } catch (error) {
            toast(errorText(error), "error");
        }
    }

    async function deletePack(pack) {
        try {
            await invoke("delete_pack", { id: pack.id });
            state.packs = state.packs.filter((entry) => entry.id !== pack.id);
            state.confirm = null;
            if (state.currentId === pack.id) {
                state.currentId = null;
                state.items = [];
                const next = state.packs[0];
                if (next) {
                    await selectPack(next.id);
                } else {
                    renderAll();
                }
            } else {
                renderAll();
            }
            toast(`Deleted “${pack.title}”.`);
        } catch (error) {
            state.confirm = null;
            renderAll();
            toast(errorText(error), "error");
        }
    }

    async function addItem(desc) {
        const pack = currentPack();
        if (!pack) {
            return;
        }
        if (!desc) {
            toast("Write something first.", "error");
            dom.itemInput.focus();
            return;
        }
        setFormBusy(dom.itemForm, true);
        try {
            const item = await invoke("add_item", { packId: pack.id, desc });
            state.items.push(item);
            state.packs = state.packs.map((entry) =>
                entry.id === pack.id
                    ? { ...entry, count: entry.count + 1 }
                    : entry,
            );
            dom.itemInput.value = "";
            renderAll();
            dom.itemList.lastElementChild?.scrollIntoView({
                block: "nearest",
            });
            dom.itemInput.focus();
        } catch (error) {
            toast(errorText(error), "error");
        } finally {
            setFormBusy(dom.itemForm, false);
        }
    }

    async function renameItem(item, rawDesc) {
        const desc = rawDesc.trim();
        if (!desc) {
            toast("A note cannot be empty.", "error");
            return;
        }
        if (desc === item.desc) {
            cancelEdit();
            return;
        }
        try {
            await invoke("update_item_desc", { id: item.id, desc });
            item.desc = desc;
            state.editingItemId = null;
            renderAll();
            toast("Note updated.");
        } catch (error) {
            toast(errorText(error), "error");
        }
    }

    async function toggleItem(item, row, check) {
        const checked = !item.checked;
        check.disabled = true;
        try {
            await invoke("set_item_checked", { id: item.id, checked });
            item.checked = checked;
            row.classList.toggle("is-done", checked);
            check.setAttribute("aria-checked", checked ? "true" : "false");
            check.setAttribute(
                "aria-label",
                (checked ? "Mark as not done: " : "Mark as done: ") + item.desc,
            );
            updateCounters();
        } catch (error) {
            toast(errorText(error), "error");
        } finally {
            check.disabled = false;
        }
    }

    async function deleteItem(item) {
        try {
            await invoke("delete_item", { id: item.id });
            state.items = state.items.filter((entry) => entry.id !== item.id);
            state.expandedDetails.delete(item.id);
            if (state.editingDetailId === item.id) {
                state.editingDetailId = null;
            }
            state.packs = state.packs.map((entry) =>
                entry.id === state.currentId
                    ? { ...entry, count: Math.max(0, entry.count - 1) }
                    : entry,
            );
            state.confirm = null;
            renderAll();
            toast("Note deleted.");
        } catch (error) {
            state.confirm = null;
            renderAll();
            toast(errorText(error), "error");
        }
    }

    /* ---------- sidebar ---------- */

    let sidebarCloseTimer = 0;
    let railCooldownUntil = 0;

    function cancelSidebarClose() {
        clearTimeout(sidebarCloseTimer);
    }

    function keepSidebarOpen() {
        return (
            dom.sidebar.matches(":hover") ||
            dom.sidebar.contains(document.activeElement) ||
            dom.packMenu.matches(":hover") ||
            state.menuPackId !== null
        );
    }

    function scheduleSidebarClose() {
        cancelSidebarClose();
        sidebarCloseTimer = setTimeout(() => {
            if (keepSidebarOpen()) {
                return;
            }
            closeSidebar();
        }, 320);
    }

    function openSidebar() {
        cancelSidebarClose();
        dom.sidebar.classList.add("open");
        dom.sidebar.removeAttribute("aria-hidden");
        dom.scrim.hidden = false;
        document.body.classList.add("sidebar-open");
        dom.sidebarToggle.setAttribute("aria-expanded", "true");
        dom.sidebarRail.setAttribute("aria-expanded", "true");
    }

    function closeSidebar() {
        cancelSidebarClose();
        closePackMenu();
        dom.sidebar.classList.remove("open");
        dom.sidebar.setAttribute("aria-hidden", "true");
        dom.scrim.hidden = true;
        document.body.classList.remove("sidebar-open");
        dom.sidebarToggle.setAttribute("aria-expanded", "false");
        dom.sidebarRail.setAttribute("aria-expanded", "false");
        // Do not instantly re-open when the pointer is still over the rail.
        railCooldownUntil = Date.now() + 600;
    }

    function toggleSidebar() {
        if (dom.sidebar.classList.contains("open")) {
            closeSidebar();
        } else {
            openSidebar();
        }
    }

    /* ---------- forms ---------- */

    function setFormBusy(form, busy) {
        for (const node of form.querySelectorAll("input, button")) {
            node.disabled = busy;
        }
        form.setAttribute("aria-busy", busy ? "true" : "false");
    }

    function bindEvents() {
        dom.packForm.addEventListener("submit", (event) => {
            event.preventDefault();
            addPack(dom.packInput.value.trim());
        });

        dom.itemForm.addEventListener("submit", (event) => {
            event.preventDefault();
            addItem(dom.itemInput.value.trim());
        });

        dom.sidebarToggle.addEventListener("click", toggleSidebar);
        dom.sidebarRail.addEventListener("click", openSidebar);
        dom.sidebarClose.addEventListener("click", closeSidebar);
        dom.scrim.addEventListener("click", closeSidebar);

        // Hovering the edge tab reveals the packs. On a touch screen the tap
        // generates mouseenter too, and the click above keeps it open.
        dom.sidebarRail.addEventListener("mouseenter", () => {
            if (Date.now() >= railCooldownUntil) {
                openSidebar();
            }
        });
        dom.sidebar.addEventListener("mouseenter", cancelSidebarClose);
        dom.sidebar.addEventListener("mouseleave", () => {
            // Keep the sidebar open while its pack menu is being used.
            if (state.menuPackId !== null) {
                return;
            }
            scheduleSidebarClose();
        });
        dom.packMenu.addEventListener("mouseenter", cancelSidebarClose);
        dom.packMenu.addEventListener("mouseleave", () => {
            if (state.menuPackId !== null) {
                return;
            }
            scheduleSidebarClose();
        });

        dom.itemMenu.addEventListener("click", (event) => {
            const button = event.target.closest("[data-menu-action]");
            if (!button || state.menuItemId === null) {
                return;
            }
            const item = state.items.find(
                (entry) => entry.id === state.menuItemId,
            );
            const action = button.dataset.menuAction;
            closeItemMenu();
            if (!item) {
                return;
            }
            if (action === "star") {
                toggleItemStar(item);
            } else if (action === "edit") {
                state.editingDetailId = null;
                state.editingItemId = item.id;
                state.confirm = null;
                renderItems();
            } else if (action === "detail") {
                state.editingItemId = null;
                state.editingDetailId = item.id;
                state.confirm = null;
                renderItems();
            } else if (action === "delete") {
                state.editingItemId = null;
                state.editingDetailId = null;
                state.confirm = { type: "item", id: item.id };
                renderItems();
            }
        });

        dom.packMenu.addEventListener("click", (event) => {
            const button = event.target.closest("[data-pack-action]");
            if (!button || state.menuPackId === null) {
                return;
            }
            const pack = state.packs.find(
                (entry) => entry.id === state.menuPackId,
            );
            const action = button.dataset.packAction;
            closePackMenu();
            if (!pack) {
                return;
            }
            if (action === "star") {
                togglePackStar(pack);
            } else if (action === "rename") {
                state.editingPackId = pack.id;
                state.confirm = null;
                renderPacks();
            } else if (action === "delete") {
                state.editingPackId = null;
                state.confirm = { type: "pack", id: pack.id };
                renderPacks();
            }
        });

        document.addEventListener("pointerdown", (event) => {
            if (state.menuItemId !== null) {
                if (
                    !dom.itemMenu.contains(event.target) &&
                    !event.target.closest?.("[data-item-menu]")
                ) {
                    closeItemMenu();
                }
            }
            if (state.menuPackId !== null) {
                if (
                    !dom.packMenu.contains(event.target) &&
                    !event.target.closest?.("[data-pack-menu]")
                ) {
                    closePackMenu();
                }
            }
        });

        dom.itemScroll.addEventListener(
            "scroll",
            () => {
                closeItemMenu();
                closePackMenu();
            },
            { passive: true },
        );
        dom.packScroll.addEventListener(
            "scroll",
            () => {
                closeItemMenu();
                closePackMenu();
            },
            { passive: true },
        );
        window.addEventListener("resize", () => {
            closeItemMenu();
            closePackMenu();
        });

        dom.emptyAction.addEventListener("click", () => {
            if (state.packs.length === 0) {
                openSidebar();
                dom.packInput.focus();
            } else {
                selectPack(state.packs[0].id);
            }
        });

        dom.retry.addEventListener("click", () => location.reload());

        document.addEventListener("keydown", (event) => {
            if (event.key !== "Escape") {
                return;
            }
            if (state.menuItemId !== null) {
                closeItemMenu(true);
                return;
            }
            if (state.menuPackId !== null) {
                closePackMenu(true);
                return;
            }
            if (dom.sidebar.classList.contains("open")) {
                closeSidebar();
            }
        });
    }

    /* ---------- boot ---------- */

    async function init() {
        document.querySelectorAll("[data-icon]").forEach((node) => {
            const name = node.dataset.icon;
            node.innerHTML = `<span class="icon icon-${name}">${svg(name)}</span>`;
            node.removeAttribute("data-icon");
        });

        bindEvents();

        if (!invoke) {
            showError(
                "TODONOH must run as the desktop app — the local backend is not available in a plain browser.",
            );
            return;
        }

        try {
            state.packs = await invoke("list_packs");
            const lastPack = readLastPack();
            const pack =
                state.packs.find((entry) => entry.id === lastPack) ??
                state.packs[0] ??
                null;
            if (pack) {
                await selectPack(pack.id);
            } else {
                renderAll();
            }
        } catch (error) {
            showError(errorText(error));
        }
    }

    init();
})();
