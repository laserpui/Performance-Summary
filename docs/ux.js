"use strict";

// Presentation only: authentication, calculations and database writes stay in app.js.
window.addEventListener("DOMContentLoaded", () => {
  const password = document.getElementById("loginPassword");
  const toggle = document.getElementById("togglePassword");
  const passwordLabel = (visible) => visible ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน";
  toggle.setAttribute("aria-label", passwordLabel(false));
  toggle.addEventListener("click", () => {
    const visible = password.type === "password";
    password.type = visible ? "text" : "password";
    toggle.textContent = visible ? "ซ่อน" : "แสดง";
    toggle.setAttribute("aria-pressed", String(visible));
    toggle.setAttribute("aria-label", passwordLabel(visible));
  });

  const menu = document.getElementById("mobileMenu");
  const trigger = document.getElementById("openMobileMenu");
  const links = document.getElementById("mobileMenuLinks");
  const search = document.getElementById("mobileMenuSearch");
  const empty = document.getElementById("mobileMenuEmpty");
  const main = document.getElementById("mainContent");
  let navigating = false;
  const groups = [...document.querySelectorAll(".sidebar .primary-nav")].map((nav) => {
    const group = document.createElement("section");
    group.append(nav.previousElementSibling.cloneNode(true), nav.cloneNode(true));
    links.append(group);
    return group;
  });
  const normalize = (text) => text.normalize("NFC").toLocaleLowerCase("th").trim();
  const filterMenu = () => {
    const terms = normalize(search.value).split(/\s+/).filter(Boolean);
    let hasResults = false;
    groups.forEach((group) => {
      let hasMatch = false;
      group.querySelectorAll("[data-view]").forEach((button) => {
        const text = normalize(button.textContent);
        const matches = terms.every((term) => text.includes(term));
        button.hidden = !matches;
        hasMatch ||= matches;
      });
      group.hidden = !hasMatch;
      hasResults ||= hasMatch;
    });
    empty.hidden = hasResults;
  };
  search.addEventListener("input", filterMenu);
  trigger.addEventListener("click", () => {
    search.value = "";
    filterMenu();
    menu.showModal();
  });
  document.getElementById("closeMobileMenu").addEventListener("click", () => menu.close());
  menu.addEventListener("click", (event) => {
    if (event.target.closest("[data-view]")) {
      navigating = true;
      menu.close();
    } else if (event.target === menu) {
      menu.close();
    }
  });
  menu.addEventListener("close", () => {
    (navigating ? main : trigger).focus({ preventScroll: true });
    navigating = false;
  });
  document.getElementById("mobileLogout").addEventListener("click", () => {
    menu.close();
    document.getElementById("logoutButton").click();
  });
  const media = window.matchMedia("(max-width: 780px)");
  media.addEventListener("change", () => { if (!media.matches && menu.open) menu.close(); });
  const updateNavigation = () => {
    const active = document.querySelector(".sidebar [data-view].active")?.dataset.view;
    const hasShortcut = [...document.querySelectorAll("#mobileNav [data-view]")].some((button) => button.dataset.view === active);
    const secondary = Boolean(active && !hasShortcut);
    trigger.classList.toggle("active", secondary);
    trigger.setAttribute("aria-label", secondary ? `เมนูทั้งหมด · ${document.getElementById("pageTitle").textContent}` : "เมนูทั้งหมด");
    links.querySelectorAll("[data-view]").forEach((button) => {
      const current = button.dataset.view === active;
      button.classList.toggle("active", current);
      if (current) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  };
  new MutationObserver(updateNavigation).observe(document.getElementById("pageTitle"), { childList: true });
  updateNavigation();

  document.querySelector(".skip-link").addEventListener("click", (event) => {
    event.preventDefault();
    const target = document.getElementById("appShell").hidden ? document.getElementById("loginEmail") : main;
    target.focus();
  });

  // Only horizontally scrollable tables need a keyboard stop and a scroll hint.
  const regions = new Map();
  const observed = new WeakMap();
  let regionCount = 0;
  const clearRegion = (wrap) => {
    ["tabindex", "role", "aria-label", "aria-describedby"].forEach((attribute) => wrap.removeAttribute(attribute));
  };
  const updateRegion = (region) => {
    const overflow = region.wrap.clientWidth > 0 && region.wrap.scrollWidth - region.wrap.clientWidth > 2;
    region.hint.hidden = !overflow;
    if (overflow) {
      region.wrap.tabIndex = 0;
      region.wrap.setAttribute("role", "region");
      region.wrap.setAttribute("aria-label", region.label);
      region.wrap.setAttribute("aria-describedby", region.hint.id);
    } else {
      clearRegion(region.wrap);
    }
  };
  const resize = new ResizeObserver((entries) => {
    new Set(entries.map(({ target }) => observed.get(target))).forEach((region) => region && updateRegion(region));
  });
  const prepareTables = () => {
    for (const [wrap, region] of regions) {
      if (wrap.isConnected && wrap.contains(region.table)) continue;
      resize.unobserve(wrap);
      resize.unobserve(region.table);
      region.hint.remove();
      clearRegion(wrap);
      regions.delete(wrap);
    }
    document.querySelectorAll("#appShell .table-wrap, #modalRoot .table-wrap").forEach((wrap) => {
      const table = wrap.querySelector("table");
      if (regions.has(wrap) || !table || wrap.hasAttribute("tabindex")) return;
      const hint = document.createElement("p");
      hint.className = "table-scroll-hint";
      hint.id = `tableScrollHint${++regionCount}`;
      hint.textContent = "↔ เลื่อนตารางเพื่อดูคอลัมน์เพิ่มเติม";
      hint.hidden = true;
      wrap.before(hint);
      const label = table.caption?.textContent.trim()
        || wrap.closest(".panel, .modal-card")?.querySelector("h2")?.textContent.trim()
        || "ตารางข้อมูล";
      const region = { wrap, table, hint, label };
      regions.set(wrap, region);
      for (const element of [wrap, table]) {
        observed.set(element, region);
        resize.observe(element);
      }
      updateRegion(region);
    });
  };
  let scheduled = false;
  const tableObserver = new MutationObserver(() => {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(() => {
      scheduled = false;
      prepareTables();
    });
  });
  for (const root of [document.getElementById("appShell"), document.getElementById("modalRoot")]) {
    tableObserver.observe(root, { childList: true, subtree: true });
  }
  prepareTables();
});
