import { describe, it, expect, afterEach } from 'vitest';
import { isStrayTypingKey } from '../strayKey';

const key = (init: KeyboardEventInit) => new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });

afterEach(() => {
  document.body.innerHTML = '';
});

describe('isStrayTypingKey', () => {
  it('takes letters and Backspace pressed on a button', () => {
    document.body.innerHTML = '<button id="theme">Theme</button>';
    document.getElementById('theme')!.focus();
    expect(isStrayTypingKey(key({ key: 'I' }))).toBe(true);
    expect(isStrayTypingKey(key({ key: 'Backspace' }))).toBe(true);
  });

  it('leaves Space and Enter to a focused button, link, summary or pressable role', () => {
    document.body.innerHTML = '<button id="b">Save</button><a id="a" href="/">Home</a><details><summary id="s">More</summary></details><div id="r" role="switch" tabindex="0">Sound</div>';
    for (const id of ['b', 'a', 's', 'r']) {
      document.getElementById(id)!.focus();
      expect(isStrayTypingKey(key({ key: ' ' })), id).toBe(false);
      expect(isStrayTypingKey(key({ key: 'Enter' })), id).toBe(false);
    }
  });

  it('takes Space when focus is on nothing pressable', () => {
    document.body.innerHTML = '<div id="d" tabindex="-1">plain</div>';
    document.getElementById('d')!.focus();
    expect(isStrayTypingKey(key({ key: ' ' }))).toBe(true);
    (document.activeElement as HTMLElement).blur();
    expect(isStrayTypingKey(key({ key: ' ' }))).toBe(true);
  });

  it('leaves shortcuts, named keys and IME composition alone', () => {
    expect(isStrayTypingKey(key({ key: 'd', ctrlKey: true }))).toBe(false);
    expect(isStrayTypingKey(key({ key: 'm', metaKey: true }))).toBe(false);
    expect(isStrayTypingKey(key({ key: 'Enter' }))).toBe(false);
    expect(isStrayTypingKey(key({ key: 'Tab' }))).toBe(false);
    expect(isStrayTypingKey(key({ key: 'a', isComposing: true }))).toBe(false);
    expect(isStrayTypingKey(key({ key: 'Process' }))).toBe(false);
  });

  it('leaves keys in a text field to the field', () => {
    document.body.innerHTML = '<input id="f"><textarea id="t"></textarea>';
    document.getElementById('f')!.focus();
    expect(isStrayTypingKey(key({ key: 'a' }))).toBe(false);
    document.getElementById('t')!.focus();
    expect(isStrayTypingKey(key({ key: 'a' }))).toBe(false);
  });

  it('never takes a key while a modal dialog is open or inside an open menu', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"><button id="b">OK</button></div>';
    document.getElementById('b')!.focus();
    expect(isStrayTypingKey(key({ key: 'a' }))).toBe(false);
    document.body.innerHTML = '<div role="menu"><button id="m">Ember</button></div>';
    document.getElementById('m')!.focus();
    expect(isStrayTypingKey(key({ key: 'a' }))).toBe(false);
  });

  it('leaves a key another handler already claimed', () => {
    const e = key({ key: 'a' });
    e.preventDefault();
    expect(isStrayTypingKey(e)).toBe(false);
  });
});
