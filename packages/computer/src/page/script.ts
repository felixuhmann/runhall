/* oxlint-disable @nkzw/no-instanceof, unicorn/consistent-function-scoping -- This runs in web pages, where
   the elements are those of the frame itself and nothing outside of the function exists. */

/**
 * Runs in every frame before the scripts of the page. It remembers which fields were passwords, and it
 * reports what a person does to `window[_id]`. The server drops reports while nothing is recorded, and
 * keeps what is typed into password fields, so that it can hide it wherever it turns up.
 *
 * It must not use anything from outside, because Playwright sends its source text to the page.
 * The rules for naming elements and for leaving out secrets follow TeamBot's recorder
 * (Apache-2.0, https://github.com/NastyRunner13/teambot).
 */
// oxlint-disable-next-line max-lines-per-function -- Its source text goes to the page, so it is one function.
export function pageScript({ id, pattern }: { id: string; pattern: string }) {
  const send = window[`_${id}`] ?? (() => Promise.resolve());

  const notTyped = /^(?:submit|button|reset|image|checkbox|radio|file|range|color|hidden)$/u;
  const secretPurpose = /password|one-time-code|cc-/iu;
  const secretWords = new RegExp(pattern, "imu");

  const clean = (text: string | null | undefined) => (text ?? "").replaceAll(/\s+/gu, " ").trim();
  const isPassword = (element: Element) =>
    element instanceof HTMLInputElement && element.type === "password";
  const isText = (element: Element) =>
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && !notTyped.test(element.type)) ||
    (element instanceof HTMLElement && element.isContentEditable);
  const valueOf = (element: HTMLElement) =>
    "value" in element ? String(element.value) : element.innerText;

  /** “Show password” turns such a field into a text field, perhaps before anyone uses it. */
  const passwords = new WeakSet<Element>();
  const wasPassword = (element: Element) => isPassword(element) || passwords.has(element);
  const types = new MutationObserver((changes) => {
    for (const { target, oldValue } of changes) {
      if (target instanceof HTMLInputElement && oldValue?.toLowerCase() === "password") {
        passwords.add(target);
      }
    }
  });
  const watched = new WeakSet<Node>();
  const watchTypes = (root: Node) => {
    if (!watched.has(root)) {
      watched.add(root);
      types.observe(root, { subtree: true, attributeFilter: ["type"], attributeOldValue: true });
    }
  };
  watchTypes(document);

  /** The boxes of a code with one character each, or none. Such a box rarely says what it is for. */
  const boxesWith = (element: HTMLElement) => {
    const root = element.getRootNode();
    if (
      !(element instanceof HTMLInputElement && element.maxLength === 1) ||
      !(root instanceof Document || root instanceof ShadowRoot)
    ) {
      return [];
    }
    const boxes = [...root.querySelectorAll("input")].filter(({ maxLength }) => maxLength === 1);
    return boxes.length < 4 ? [] : boxes;
  };

  const numbers = new WeakMap<Element, string>();
  /** `isWhole` when someone is done with it for now. A code is whole once each box has its character. */
  const reportPassword = (element: HTMLElement, isDone: boolean) => {
    const boxes = boxesWith(element);
    const key = boxes[0] ?? element;
    const field = numbers.get(key) ?? String(Math.random());
    numbers.set(key, field);
    const password = boxes.map(({ value }) => value).join("") || valueOf(element);
    const isWhole = boxes.length > 0 ? boxes.every(({ value }) => value !== "") : isDone;
    void send({ field, password, isWhole });
  };

  const ownLabels = (element: Element) => {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    ) {
      return [...(element.labels ?? [])];
    }
    // A label around a text that can be edited does not know it.
    return element instanceof HTMLElement && element.isContentEditable
      ? [element.closest("label")]
      : [];
  };

  /** The words that a page gives an element, without what is typed into it. */
  const labelOf = (element: HTMLElement) => {
    const labelled = clean(element.getAttribute("aria-labelledby"))
      .split(" ")
      .map((id) => document.querySelector("#" + CSS.escape(id || "-")));
    const labels = [...labelled, ...ownLabels(element)].map((label) => {
      const copy = document.createElement("div");
      copy.append(...(label?.cloneNode(true).childNodes ?? []));
      for (const field of copy.querySelectorAll("input,textarea,select,[contenteditable]")) {
        field.remove();
      }
      return clean(copy.textContent);
    });
    return clean(element.getAttribute("aria-label")) || clean(labels.join(" "));
  };

  /** What a button says. The content of a field is not a name. */
  const wordsOn = (element: HTMLElement) => {
    if (element instanceof HTMLInputElement) {
      return /^(?:submit|button|reset)$/u.test(element.type) ? element.value : "";
    }
    return isText(element) || element instanceof HTMLSelectElement ? "" : element.innerText;
  };

  const targetOf = (element: HTMLElement) => ({
    role: element.getAttribute("role") ?? element.tagName.toLowerCase(),
    name:
      labelOf(element) ||
      clean(element.getAttribute("placeholder")) ||
      clean(wordsOn(element)) ||
      clean(element.title) ||
      clean(element.getAttribute("alt")) ||
      clean(element.getAttribute("name")),
  });

  const isSecret = (element: HTMLElement) =>
    wasPassword(element) ||
    boxesWith(element).length > 0 ||
    secretPurpose.test(element.getAttribute("autocomplete") ?? "") ||
    secretWords.test(
      [
        // A name in the code of a page says less than a label, so it never counts as a whole one.
        `. ${element.getAttribute("name") ?? ""} ${element.id} ${element.title}`.replaceAll(
          /[_-]/gu,
          " ",
        ),
        element.getAttribute("placeholder"),
        labelOf(element),
      ].join("\n"),
    );

  /** Takes few digits, and `autocomplete` does not say that they are something else. */
  const isShort = (element: HTMLElement) =>
    element instanceof HTMLInputElement &&
    /^(?:on|off)?$/u.test(element.autocomplete) &&
    (element.inputMode === "numeric" || (element.maxLength >= 4 && element.maxLength <= 8));

  const report = (element: HTMLElement, action: object) =>
    void send({
      target: targetOf(element),
      isPassword: isSecret(element),
      isShort: isShort(element),
      ...action,
    });

  /** The value that was there or was reported last, so that a field is reported once for each change. */
  const values = new WeakMap<Element, string>();
  const reportText = (element: HTMLElement) => {
    const value = valueOf(element);
    if (value !== values.get(element)) {
      values.set(element, value);
      const secret = isSecret(element);
      if (secret) {
        // A page can take over what someone pastes, and then no input event says so.
        reportPassword(element, true);
      }
      report(element, { kind: "type", value: secret ? null : value });
    }
  };

  /** The field in use, or null. */
  const fieldInUse = () => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }
    return active instanceof HTMLElement && isText(active) ? active : null;
  };

  /** Frames have their own `HTMLElement`, but the first element of the path is always from this one. */
  const elementOf = (event: Event) => {
    const [element] = event.composedPath();
    if (!(element instanceof HTMLElement)) {
      return element instanceof Element ? element.closest<HTMLElement>("button,a,[role]") : null;
    }
    let host = element;
    while (host.isContentEditable && host.parentElement?.isContentEditable) {
      host = host.parentElement;
    }
    return host;
  };
  const listen = <Type extends keyof WindowEventMap>(
    type: Type,
    react: (element: HTMLElement, event: WindowEventMap[Type]) => void,
  ) =>
    window.addEventListener(
      type,
      (event) => {
        // What happens inside a shadow root is not seen from the document.
        for (const node of event.composedPath()) {
          if (node instanceof ShadowRoot) {
            watchTypes(node);
          }
        }
        const element = elementOf(event);
        if (event.isTrusted && element) {
          react(element, event);
        }
      },
      true,
    );

  listen("focusin", (element) => {
    if (isSecret(element)) {
      passwords.add(element);
    }
    if (isText(element) && !values.has(element)) {
      values.set(element, valueOf(element));
    }
  });
  listen("focusout", (element) => {
    if (isText(element)) {
      reportText(element);
    }
  });
  // `change` does not leave a shadow root, `input` does.
  listen("input", (element) => {
    if (isText(element) && isSecret(element)) {
      passwords.add(element);
      reportPassword(element, false);
    } else if (element instanceof HTMLSelectElement) {
      const chosen = [...element.selectedOptions].map((option) => clean(option.text)).join(", ");
      report(element, { kind: "choose", value: isSecret(element) ? null : chosen });
    } else if (element instanceof HTMLInputElement && /^(?:checkbox|radio)$/u.test(element.type)) {
      report(element, { kind: "check", checked: element.checked });
    } else if (element instanceof HTMLInputElement && element.type === "file") {
      const names = [...(element.files ?? [])].map((file) => file.name).join(", ");
      report(element, { kind: "upload", value: names });
    }
  });

  let isEntering = false;
  listen("keyup", (_, event) => {
    isEntering &&= event.key !== "Enter";
  });
  listen("keydown", (element, event) => {
    isEntering = event.key === "Enter";
    const isNewLine = element instanceof HTMLTextAreaElement || element.isContentEditable;
    if (event.repeat || !(event.key === "Escape" || (event.key === "Enter" && !isNewLine))) {
      return;
    }
    if (isText(element)) {
      reportText(element);
    }
    report(element, { kind: "press", key: event.key });
  });
  listen("click", (element, event) => {
    // The browser makes such a click itself when Enter sends a form, before anyone lets go of the key.
    if (event.detail === 0 && isEntering) {
      return;
    }
    const field = fieldInUse();
    if (field && field !== element && isSecret(field)) {
      // A page can keep the focus in its field, and then nothing else says that someone is done there.
      reportPassword(field, true);
    }
    const control =
      element.closest<HTMLElement>("a,button,input,select,textarea,label,summary,[role]") ??
      element;
    // What happens in a field is reported by its new value.
    const isReported =
      isText(control) ||
      control.matches("select,option,input:is([type=checkbox],[type=radio],[type=file])") ||
      (control instanceof HTMLLabelElement && control.control);
    if (!isReported && control !== document.body && control !== document.documentElement) {
      report(control, { kind: "click" });
    }
  });

  const fields: FieldsOfPage = {
    wasPassword: (element) => element instanceof HTMLElement && isSecret(element),
    /** Reports the field in use. Resolves when the server has everything from this frame. */
    async flush() {
      const field = fieldInUse();
      if (field) {
        reportText(field);
      }
      await send(null);
    },
  };
  window[`fields_${id}`] = fields;
}

declare global {
  interface Window {
    [report: `_${string}`]: ((action: unknown) => Promise<void>) | undefined;
    [fields: `fields_${string}`]: FieldsOfPage | undefined;
  }
}

type FieldsOfPage = {
  wasPassword: (element: Element) => boolean;
  flush: () => Promise<void>;
};
