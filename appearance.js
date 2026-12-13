'use strict';
(() => {
  const root = document.documentElement, key = 'jopa-appearance-v1';
  const defaults = {layout:'studio', accent:'red', density:'comfortable'};
  const choices = {layout:['studio','theater','stack'], accent:['red','amber','mint','violet'], density:['comfortable','compact']};
  let preferences = {...defaults};
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    for (const name of Object.keys(defaults)) if (choices[name].includes(saved?.[name])) preferences[name] = saved[name];
  } catch {}
  const controls = document.querySelectorAll('[data-appearance]');
  function apply() {
    Object.assign(root.dataset, preferences);
    controls.forEach(control => control.value = preferences[control.dataset.appearance]);
  }
  function save() {
    apply();
    try { localStorage.setItem(key, JSON.stringify(preferences)); } catch {}
  }
  controls.forEach(control => control.addEventListener('change', () => {
    const name = control.dataset.appearance;
    if (choices[name].includes(control.value)) { preferences[name] = control.value; save(); }
  }));
  document.querySelector('[data-appearance-reset]')?.addEventListener('click', () => { preferences = {...defaults}; save(); });
  apply();
})();
