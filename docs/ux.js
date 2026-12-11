"use strict";

// Presentation only: authentication, calculations and database writes stay in app.js.
window.addEventListener("DOMContentLoaded", () => {
  const password = document.getElementById("loginPassword");
  const toggle = document.getElementById("togglePassword");
  toggle.addEventListener("click", () => {
    const visible = password.type === "password";
    password.type = visible ? "text" : "password";
    toggle.textContent = visible ? "ซ่อน" : "แสดง";
    toggle.setAttribute("aria-pressed", String(visible));
    toggle.setAttribute("aria-label", visible ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน");
  });
  toggle.setAttribute("aria-label", "แสดงรหัสผ่าน");
  const menu = document.getElementById("mobileMenu");
  const trigger = document.getElementById("openMobileMenu");
  const links = document.getElementById("mobileMenuLinks");
  document.querySelectorAll(".sidebar .primary-nav").forEach((nav) => links.append(nav.cloneNode(true)));
  trigger.addEventListener("click", () => menu.showModal());
  document.getElementById("closeMobileMenu").addEventListener("click", () => menu.close());
  menu.addEventListener("click", (event) => {
    if (event.target.closest("[data-view]") || event.target === menu) menu.close();
  });
  menu.addEventListener("close", () => trigger.focus({ preventScroll: true }));
  document.getElementById("mobileLogout").addEventListener("click", () => {
    menu.close();
    document.getElementById("logoutButton").click();
  });
  const media = window.matchMedia("(max-width: 780px)");
  media.addEventListener("change", () => { if (!media.matches && menu.open) menu.close(); });
  const updateNavigation = () => {
    const active = document.querySelector(".sidebar [data-view].active")?.dataset.view;
    const secondary = active && !["dashboard", "monthly", "workday", "performance"].includes(active);
    trigger.classList.toggle("active", Boolean(secondary));
    trigger.setAttribute("aria-label", secondary ? `เมนูทั้งหมด · ${document.getElementById("pageTitle").textContent}` : "เมนูทั้งหมด");
    links.querySelectorAll("[data-view]").forEach((button) => {
      const current = button.dataset.view === active;
      button.classList.toggle("active", current);
      if (current) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  };
  new MutationObserver(updateNavigation).observe(document.getElementById("pageTitle"), {childList: true});
  updateNavigation();
  // Give wide reports a keyboard scroll target and a discoverable mobile hint.
  const prepareTables = () => document.querySelectorAll(".table-wrap:not([tabindex])").forEach((wrap) => {
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "ตารางข้อมูล เลื่อนซ้ายขวาเพื่อดูทุกคอลัมน์");
    const hint = document.createElement("p");
    hint.className = "table-scroll-hint";
    hint.textContent = "เลื่อนตารางซ้าย–ขวาเพื่อดูข้อมูลเพิ่มเติม ↔";
    wrap.before(hint);
  });
  new MutationObserver(prepareTables).observe(document.getElementById("appShell"), {childList: true, subtree: true});
  prepareTables();
});
