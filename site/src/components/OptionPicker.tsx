// Option rows (selection indicator, highlighted row, label + meta layout) are adapted from
// assistant-ui/tool-ui OptionList (apps/www/components/tool-ui/option-list/option-list.tsx
// @ 49a870286facdbf28160cd647f0d337ebdc9b275). MIT License, Copyright (c) 2025 AgentbaseAI Inc.
// The upstream repository is archived; see THIRD_PARTY_NOTICES.md. The searchable popup itself
// uses Radix Popover and cmdk, and the short fixed list uses Radix Select.
import { useId, useRef, useState, type Ref } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Select from "@radix-ui/react-select";
import { Command } from "cmdk";
import { ChevronIcon, SearchIcon } from "./icons";

export type PickerOption = { value: string; label: string; meta?: string };

const itemKey = (value: string) => "option:" + value;

const tabbable = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** The tabbable control after `from` in document order, ignoring open picker popups. */
function nextTabbable(from: HTMLElement): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(tabbable)]
    .filter(el => el === from || (el.tabIndex >= 0 && !el.closest(".picker-content") && el.getClientRects().length > 0));
  return all[all.indexOf(from) + 1] ?? null;
}

type OptionPickerProps = {
  labelId: string;
  name: string;
  allLabel: string;
  allMeta?: string;
  options: PickerOption[];
  value: string;
  onChange: (value: string) => void;
  searchLabel: string;
  placeholder: string;
  emptyText: string;
  triggerRef?: Ref<HTMLButtonElement>;
};

/** A select-only combobox trigger that opens a bounded, searchable option list. */
export function OptionPicker({ labelId, name, allLabel, allMeta, options, value, onChange, searchLabel, placeholder, emptyText, triggerRef }: OptionPickerProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const tabOut = useRef(false);
  const setTrigger = (node: HTMLButtonElement | null) => {
    trigger.current = node;
    if (typeof triggerRef === "function") triggerRef(node);
    else if (triggerRef) (triggerRef as { current: HTMLButtonElement | null }).current = node;
  };
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(itemKey(value));
  const choices: PickerOption[] = [{ value: "", label: allLabel, meta: allMeta }, ...options];
  const needle = query.trim().toLocaleLowerCase();
  const shown = needle ? choices.filter(option => option.value && option.label.toLocaleLowerCase().includes(needle)) : choices;
  const current = choices.find(option => option.value === value) ?? { value, label: value || allLabel };
  const show = (seed: string) => { setQuery(seed); setActive(itemKey(value)); setOpen(true); };
  const close = () => { setOpen(false); setQuery(""); };
  const choose = (next: string) => { close(); if (next !== value) onChange(next); };
  return <Popover.Root open={open} onOpenChange={next => next ? show("") : close()}>
    <Popover.Trigger asChild>
      <button ref={setTrigger} type="button" role="combobox" className="picker-trigger" aria-labelledby={labelId} title={current.label}
        data-empty={!value || undefined}
        onKeyDown={event => {
          if (event.altKey || event.ctrlKey || event.metaKey || open) return;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); show(""); }
          else if (event.key.length === 1 && event.key !== " " && event.key !== "/") { event.preventDefault(); show(event.key); }
        }}>
        <span className="picker-value">{current.label}</span><ChevronIcon className="picker-chevron"/>
      </button>
    </Popover.Trigger>
    <Popover.Content className="picker-content" align="start" sideOffset={6} collisionPadding={12} aria-label={`Choose ${name.toLowerCase()}`}
      onOpenAutoFocus={event => {
        event.preventDefault();
        const field = input.current;
        field?.focus();
        field?.setSelectionRange(field.value.length, field.value.length);
      }}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        event.preventDefault();
        tabOut.current = !event.shiftKey;
        close();
      }}
      onCloseAutoFocus={event => {
        if (!tabOut.current) return;
        tabOut.current = false;
        const next = trigger.current && nextTabbable(trigger.current);
        if (next) { event.preventDefault(); next.focus(); }
      }}>
      <Command label={searchLabel} shouldFilter={false} loop value={active} onValueChange={setActive}>
        <div className="picker-search"><SearchIcon/>
          <Command.Input ref={input} value={query} onValueChange={setQuery} placeholder={placeholder}/>
        </div>
        <Command.List className="picker-list" label={`${name} options`}>
          <Command.Empty className="picker-empty">{emptyText} “{query.trim()}”.</Command.Empty>
          {shown.map((option, index) => {
            const chosen = option.value === value;
            const metaId = option.meta ? `${id}-meta-${index}` : undefined;
            return <Command.Item key={itemKey(option.value)} value={itemKey(option.value)} onSelect={() => choose(option.value)}
              className="picker-option" aria-label={option.label} aria-checked={chosen} aria-describedby={metaId} data-chosen={chosen || undefined}>
              <span className="picker-indicator" aria-hidden="true"/>
              <span className="picker-option-label">{option.label}</span>
              {option.meta && <span className="picker-option-meta" id={metaId}>{option.meta}</span>}
            </Command.Item>;
          })}
        </Command.List>
      </Command>
    </Popover.Content>
  </Popover.Root>;
}

/** A short fixed list (no search) using the same trigger and option rows. */
export function ChoiceSelect({ labelId, options, value, onChange }: { labelId: string; options: PickerOption[]; value: string; onChange: (value: string) => void }) {
  return <Select.Root value={value} onValueChange={onChange}>
    <Select.Trigger className="picker-trigger" aria-labelledby={labelId}>
      <span className="picker-value"><Select.Value/></span><Select.Icon asChild><ChevronIcon className="picker-chevron"/></Select.Icon>
    </Select.Trigger>
    <Select.Content className="picker-content select-content" position="popper" align="start" sideOffset={6} collisionPadding={12}>
      <Select.Viewport className="picker-list">
        {options.map(option => <Select.Item key={option.value} value={option.value} className="picker-option">
          <span className="picker-indicator" aria-hidden="true"/>
          <span className="picker-option-label"><Select.ItemText>{option.label}</Select.ItemText></span>
          {option.meta && <span className="picker-option-meta">{option.meta}</span>}
        </Select.Item>)}
      </Select.Viewport>
    </Select.Content>
  </Select.Root>;
}
