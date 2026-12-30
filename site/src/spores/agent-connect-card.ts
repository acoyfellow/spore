import { Effect } from "effect";
import { Component, Mount } from "effect/ui";
import type * as Html from "effect/ui/html/Html";
import { checkIcon, copyIcon } from "./icons";

const SPORE_ORIGIN = "https://spore.customer0.dev";
const MCP_URL = `${SPORE_ORIGIN}/mcp`;
const COPIED_MS = 1800;

interface ConnectMode {
  readonly id: string;
  readonly label: string;
  readonly copyLabel: string;
  readonly text: string;
  readonly hint: string;
  readonly shell: boolean;
}

const CONNECT_MODES: ReadonlyArray<ConnectMode> = [
  {
    id: "prompt",
    label: "Prompt",
    copyLabel: "Copy prompt",
    text: `Read ${SPORE_ORIGIN}/SKILL.md and connect Spore for this project.`,
    hint: "Paste into any coding agent. Nothing to install.",
    shell: false,
  },
  {
    id: "install",
    label: "Install",
    copyLabel: "Copy install command",
    text: `curl -fsSL ${SPORE_ORIGIN}/install.sh | sh`,
    hint: "Auto-detects Claude Code, Codex, Cursor, OpenCode, Pi, and Windsurf.",
    shell: true,
  },
  {
    id: "skills",
    label: "Skills",
    copyLabel: "Copy skills command",
    text: "npx skills add acoyfellow/spore",
    hint: "Installs SKILL.md with the open Agent Skills CLI.",
    shell: true,
  },
  {
    id: "mcp",
    label: "MCP",
    copyLabel: "Copy MCP URL",
    text: MCP_URL,
    hint: "Add as a Streamable HTTP server in any MCP client.",
    shell: false,
  },
];

const MANUAL_CONFIGS = [
  {
    id: "claude",
    label: "Claude Code",
    copyLabel: "Copy Claude Code command",
    text: `claude mcp add --transport http spore ${MCP_URL}`,
  },
  {
    id: "json",
    label: "mcpServers JSON",
    copyLabel: "Copy mcpServers JSON",
    text: JSON.stringify({ mcpServers: { spore: { url: MCP_URL } } }, null, 2),
  },
] as const;

const AGENT_MARKS: ReadonlyArray<{ readonly name: string; readonly paths: ReadonlyArray<string> }> = [
  {
    name: "Claude Code",
    paths: [
      "M20.998 10.949H24v3.102h-3v3.028h-1.487V20H18v-2.921h-1.487V20H15v-2.921H9V20H7.488v-2.921H6V20H4.487v-2.921H3V14.05H0V10.95h3V5h17.998v5.949zM6 10.949h1.488V8.102H6v2.847zm10.51 0H18V8.102h-1.49v2.847z",
    ],
  },
  {
    name: "Codex",
    paths: [
      "M8.086.457a6.105 6.105 0 013.046-.415c1.333.153 2.521.72 3.564 1.7a.117.117 0 00.107.029c1.408-.346 2.762-.224 4.061.366l.063.03.154.076c1.357.703 2.33 1.77 2.918 3.198.278.679.418 1.388.421 2.126a5.655 5.655 0 01-.18 1.631.167.167 0 00.04.155 5.982 5.982 0 011.578 2.891c.385 1.901-.01 3.615-1.183 5.14l-.182.22a6.063 6.063 0 01-2.934 1.851.162.162 0 00-.108.102c-.255.736-.511 1.364-.987 1.992-1.199 1.582-2.962 2.462-4.948 2.451-1.583-.008-2.986-.587-4.21-1.736a.145.145 0 00-.14-.032c-.518.167-1.04.191-1.604.185a5.924 5.924 0 01-2.595-.622 6.058 6.058 0 01-2.146-1.781c-.203-.269-.404-.522-.551-.821a7.74 7.74 0 01-.495-1.283 6.11 6.11 0 01-.017-3.064.166.166 0 00.008-.074.115.115 0 00-.037-.064 5.958 5.958 0 01-1.38-2.202 5.196 5.196 0 01-.333-1.589 6.915 6.915 0 01.188-2.132c.45-1.484 1.309-2.648 2.577-3.493.282-.188.55-.334.802-.438.286-.12.573-.22.861-.304a.129.129 0 00.087-.087A6.016 6.016 0 015.635 2.31C6.315 1.464 7.132.846 8.086.457zm-.804 7.85a.848.848 0 00-1.473.842l1.694 2.965-1.688 2.848a.849.849 0 001.46.864l1.94-3.272a.849.849 0 00.007-.854l-1.94-3.393zm5.446 6.24a.849.849 0 000 1.695h4.848a.849.849 0 000-1.696h-4.848z",
    ],
  },
  {
    name: "Cursor",
    paths: [
      "M22.106 5.68L12.5.135a.998.998 0 00-.998 0L1.893 5.68a.84.84 0 00-.419.726v11.186c0 .3.16.577.42.727l9.607 5.547a.999.999 0 00.998 0l9.608-5.547a.84.84 0 00.42-.727V6.407a.84.84 0 00-.42-.726zm-.603 1.176L12.228 22.92c-.063.108-.228.064-.228-.061V12.34a.59.59 0 00-.295-.51l-9.11-5.26c-.107-.062-.063-.228.062-.228h18.55c.264 0 .428.286.296.514z",
    ],
  },
  {
    name: "OpenCode",
    paths: [
      "M16 6H8v12h8V6zm4 16H4V2h16v20z",
    ],
  },
  {
    name: "Pi",
    paths: [
      "M1 1h16.5v11H12v5.5H6.5V23H1V1zm5.5 5.5V12H12V6.5H6.5z",
      "M17.5 12H23v11h-5.5V12z",
    ],
  },
  {
    name: "GitHub Copilot",
    paths: [
      "M19.245 5.364c1.322 1.36 1.877 3.216 2.11 5.817.622 0 1.2.135 1.592.654l.73.964c.21.278.323.61.323.955v2.62c0 .339-.173.669-.453.868C20.239 19.602 16.157 21.5 12 21.5c-4.6 0-9.205-2.583-11.547-4.258-.28-.2-.452-.53-.453-.868v-2.62c0-.345.113-.679.321-.956l.73-.963c.392-.517.974-.654 1.593-.654l.029-.297c.25-2.446.81-4.213 2.082-5.52 2.461-2.54 5.71-2.851 7.146-2.864h.198c1.436.013 4.685.323 7.146 2.864zm-7.244 4.328c-.284 0-.613.016-.962.05-.123.447-.305.85-.57 1.108-1.05 1.023-2.316 1.18-2.994 1.18-.638 0-1.306-.13-1.851-.464-.516.165-1.012.403-1.044.996a65.882 65.882 0 00-.063 2.884l-.002.48c-.002.563-.005 1.126-.013 1.69.002.326.204.63.51.765 2.482 1.102 4.83 1.657 6.99 1.657 2.156 0 4.504-.555 6.985-1.657a.854.854 0 00.51-.766c.03-1.682.006-3.372-.076-5.053-.031-.596-.528-.83-1.046-.996-.546.333-1.212.464-1.85.464-.677 0-1.942-.157-2.993-1.18-.266-.258-.447-.661-.57-1.108-.32-.032-.64-.049-.96-.05zm-2.525 4.013c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zm5 0c.539 0 .976.426.976.95v1.753c0 .525-.437.95-.976.95a.964.964 0 01-.976-.95v-1.752c0-.525.437-.951.976-.951zM7.635 5.087c-1.05.102-1.935.438-2.385.906-.975 1.037-.765 3.668-.21 4.224.405.394 1.17.657 1.995.657h.09c.649-.013 1.785-.176 2.73-1.11.435-.41.705-1.433.675-2.47-.03-.834-.27-1.52-.63-1.813-.39-.336-1.275-.482-2.265-.394zm6.465.394c-.36.292-.6.98-.63 1.813-.03 1.037.24 2.06.675 2.47.968.957 2.136 1.104 2.776 1.11h.044c.825 0 1.59-.263 1.995-.657.555-.556.765-3.187-.21-4.224-.45-.468-1.335-.804-2.385-.906-.99-.088-1.875.058-2.265.394zM12 7.615c-.24 0-.525.015-.84.044.03.16.045.336.06.526l-.001.159a2.94 2.94 0 01-.014.25c.225-.022.425-.027.612-.028h.366c.187 0 .387.006.612.028-.015-.146-.015-.277-.015-.409.015-.19.03-.365.06-.526a9.29 9.29 0 00-.84-.044z",
    ],
  },
  {
    name: "Grok",
    paths: [
      "M9.27 15.29l7.978-5.897c.391-.29.95-.177 1.137.272.98 2.369.542 5.215-1.41 7.169-1.951 1.954-4.667 2.382-7.149 1.406l-2.711 1.257c3.889 2.661 8.611 2.003 11.562-.953 2.341-2.344 3.066-5.539 2.388-8.42l.006.007c-.983-4.232.242-5.924 2.75-9.383.06-.082.12-.164.179-.248l-3.301 3.305v-.01L9.267 15.292M7.623 16.723c-2.792-2.67-2.31-6.801.071-9.184 1.761-1.763 4.647-2.483 7.166-1.425l2.705-1.25a7.808 7.808 0 00-1.829-1A8.975 8.975 0 005.984 5.83c-2.533 2.536-3.33 6.436-1.962 9.764 1.022 2.487-.653 4.246-2.34 6.022-.599.63-1.199 1.259-1.682 1.925l7.62-6.815",
    ],
  },
  {
    name: "Windsurf",
    paths: [
      "M23.78 5.004h-.228a2.187 2.187 0 00-2.18 2.196v4.912c0 .98-.804 1.775-1.76 1.775a1.818 1.818 0 01-1.472-.773L13.168 5.95a2.197 2.197 0 00-1.81-.95c-1.134 0-2.154.972-2.154 2.173v4.94c0 .98-.797 1.775-1.76 1.775-.57 0-1.136-.289-1.472-.773L.408 5.098C.282 4.918 0 5.007 0 5.228v4.284c0 .216.066.426.188.604l5.475 7.889c.324.466.8.812 1.351.938 1.377.316 2.645-.754 2.645-2.117V11.89c0-.98.787-1.775 1.76-1.775h.002c.586 0 1.135.288 1.472.773l4.972 7.163a2.15 2.15 0 001.81.95c1.158 0 2.151-.973 2.151-2.173v-4.939c0-.98.787-1.775 1.76-1.775h.194c.122 0 .22-.1.22-.222V5.225a.221.221 0 00-.22-.222z",
    ],
  },
  {
    name: "Devin",
    paths: [
      "M2.033 9.867l2.554 1.483a.589.589 0 00.592 0l2.554-1.483.01-.008a.608.608 0 00.11-.084l.013-.015a.631.631 0 00.076-.1c.003-.005.008-.01.01-.016a.558.558 0 00.052-.125l.007-.028a.611.611 0 00.019-.14V7.868c0-.572.307-1.105.8-1.392a1.595 1.595 0 011.598 0l1.277.742a.54.54 0 00.129.053l.028.01c.044.01.088.015.133.016h.006l.013-.002a.587.587 0 00.27-.074l.011-.004 2.554-1.483a.596.596 0 00.297-.516V2.253a.595.595 0 00-.297-.516L12.293.257a.587.587 0 00-.591 0L9.148 1.737l-.01.01a.609.609 0 00-.109.083l-.014.015a.632.632 0 00-.076.1c-.003.005-.008.01-.01.016a.57.57 0 00-.052.124l-.007.028a.612.612 0 00-.018.14v1.483c0 .572-.307 1.105-.8 1.393a1.597 1.597 0 01-1.599 0l-1.276-.742a.603.603 0 00-.13-.053l-.028-.008a.658.658 0 00-.133-.018h-.02a.57.57 0 00-.269.074c-.003.002-.008.002-.012.005L2.033 5.872a.596.596 0 00-.297.515v2.966c0 .213.113.41.297.515z",
      "M15.943 10.607a1.596 1.596 0 011.599 0l1.276.74c.041.025.085.04.13.055l.028.008c.043.01.088.016.133.018h.005c.005 0 .01-.002.014-.003a.474.474 0 00.122-.016l.021-.005a.616.616 0 00.126-.052c.004-.002.009-.002.013-.005l2.554-1.482a.597.597 0 00.297-.516V6.383a.596.596 0 00-.297-.515l-2.552-1.483a.587.587 0 00-.592 0l-2.553 1.482-.011.008a.61.61 0 00-.108.084l-.014.016a.637.637 0 00-.076.1c-.003.005-.008.01-.01.016a.57.57 0 00-.052.124l-.007.029a.612.612 0 00-.018.14v1.482c0 .572-.307 1.105-.8 1.393a1.597 1.597 0 01-1.599 0l-1.276-.742a.584.584 0 00-.13-.053l-.028-.008a.62.62 0 00-.133-.018h-.02a.587.587 0 00-.269.074l-.012.004L9.15 10a.596.596 0 00-.296.516v2.966c0 .212.112.409.296.515l2.554 1.483s.008.002.012.005c.04.022.082.04.126.052l.02.004a.57.57 0 00.123.017l.014.002h.006c.054 0 .108-.01.16-.025a.587.587 0 00.13-.054l1.277-.741a1.597 1.597 0 012.398 1.392v1.482c0 .049.007.095.019.14l.007.028a.619.619 0 00.051.125c.004.006.008.01.01.016a.6.6 0 00.076.1l.014.015c.033.032.069.06.108.084.004.002.006.006.011.008l2.554 1.483a.59.59 0 00.593 0l2.554-1.483a.597.597 0 00.296-.516v-2.965a.595.595 0 00-.296-.516l-2.554-1.483s-.008-.002-.012-.005a.54.54 0 00-.126-.051c-.007-.003-.013-.003-.02-.005a.635.635 0 00-.125-.017h-.018a.557.557 0 00-.16.026.588.588 0 00-.13.053l-1.276.742a1.595 1.595 0 01-1.598 0 1.615 1.615 0 010-2.785l-.005-.001z",
      "M14.848 18.265l-2.554-1.482-.012-.005a.526.526 0 00-.126-.052c-.007-.002-.014-.002-.02-.005a.64.64 0 00-.124-.017h-.02a.56.56 0 00-.16.026.588.588 0 00-.13.053l-1.276.742a1.594 1.594 0 01-1.598 0c-.493-.286-.8-.82-.8-1.393V14.65a.563.563 0 00-.018-.14l-.008-.028a.604.604 0 00-.051-.124l-.01-.017a.603.603 0 00-.076-.1l-.014-.015a.596.596 0 00-.109-.084c-.003-.002-.005-.006-.01-.008L5.178 12.65a.587.587 0 00-.591 0l-2.554 1.483a.596.596 0 00-.297.516v2.965c0 .213.113.41.297.516l2.554 1.483.012.004a.618.618 0 00.267.074l.016.002h.007a.55.55 0 00.16-.026.584.584 0 00.129-.053l1.277-.742a1.597 1.597 0 012.398 1.393v1.482c0 .05.007.095.019.14l.007.028c.013.044.03.085.051.125l.01.016c.022.036.047.07.076.1l.014.015c.032.032.069.06.109.084l.01.008 2.554 1.483a.587.587 0 00.593 0l2.554-1.483a.596.596 0 00.296-.515v-2.966a.596.596 0 00-.296-.516h-.002z",
    ],
  },
];

const AgentConnectMount = Mount.make("AgentConnectMount", {}, (host: HTMLElement) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const tabs = Array.from(host.querySelectorAll<HTMLButtonElement>("[data-connect-tab]"));
      const panels = Array.from(host.querySelectorAll<HTMLElement>("[data-connect-panel]"));
      const status = host.querySelector<HTMLElement>("[data-connect-status]");
      let disposed = false;
      let activeCopy: HTMLButtonElement | null = null;
      let copyTimer: number | null = null;

      const resetCopy = () => {
        if (copyTimer !== null) {
          window.clearTimeout(copyTimer);
          copyTimer = null;
        }
        activeCopy?.removeAttribute("data-copied");
        activeCopy = null;
        if (status) {status.textContent = "";}
      };

      const select = (id: string) => {
        resetCopy();
        for (const tab of tabs) {
          const selected = tab.dataset.connectTab === id;
          tab.setAttribute("aria-selected", selected ? "true" : "false");
          tab.tabIndex = selected ? 0 : -1;
        }
        for (const panel of panels) {
          panel.dataset.active = panel.dataset.connectPanel === id ? "true" : "false";
        }
      };

      const selectSource = (source: HTMLElement) => {
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(source);
        selection?.removeAllRanges();
        selection?.addRange(range);
      };

      const copy = async (button: HTMLButtonElement) => {
        const source = host.querySelector<HTMLElement>(`[data-connect-source="${button.dataset.connectCopy}"]`);
        if (!source) {return;}
        let copied: boolean;
        try {
          await navigator.clipboard.writeText(source.textContent ?? "");
          copied = true;
        } catch {
          selectSource(source);
          copied = document.execCommand("copy");
        }
        if (disposed) {return;}
        resetCopy();
        if (!copied) {
          if (status) {status.textContent = "Copy was blocked. The text is selected.";}
          return;
        }
        activeCopy = button;
        button.dataset.copied = "true";
        if (status) {status.textContent = "Copied";}
        copyTimer = window.setTimeout(resetCopy, COPIED_MS);
      };

      const onClick = (ev: MouseEvent) => {
        if (!(ev.target instanceof Element)) {return;}
        const tab = ev.target.closest<HTMLButtonElement>("[data-connect-tab]");
        if (tab?.dataset.connectTab) {
          select(tab.dataset.connectTab);
          return;
        }
        const button = ev.target.closest<HTMLButtonElement>("[data-connect-copy]");
        if (button) {void copy(button);}
      };

      const onKeydown = (ev: KeyboardEvent) => {
        const index = tabs.indexOf(ev.target as HTMLButtonElement);
        if (index < 0) {return;}
        const targets: Record<string, number> = {
          ArrowRight: (index + 1) % tabs.length,
          ArrowLeft: (index - 1 + tabs.length) % tabs.length,
          Home: 0,
          End: tabs.length - 1,
        };
        const next = tabs[targets[ev.key] ?? -1];
        if (!next?.dataset.connectTab) {return;}
        ev.preventDefault();
        select(next.dataset.connectTab);
        next.focus();
      };

      host.addEventListener("click", onClick);
      host.addEventListener("keydown", onKeydown);

      return () => {
        disposed = true;
        resetCopy();
        host.removeEventListener("click", onClick);
        host.removeEventListener("keydown", onKeydown);
      };
    }),
    (cleanup) => Effect.sync(cleanup)
  ).pipe(Effect.as(Component.noop))
);

function breakableText<M>(h: Html.H<M>, text: string) {
  return text.split(/(?<=[^/]\/)(?=[^/])/).flatMap((part, index) => (index === 0 ? [part] : [h.wbr, part]));
}

function renderCopyButton<M>(h: Html.H<M>, id: string, label: string, variant: string) {
  return h.button
    .attr("type", "button")
    .attr("aria-label", label)
    .attr("data-connect-copy", id)
    .class(`sp-btn sp-btn-sm ${variant} sp-connect-copy`)
    .children(
      h.span.class("sp-connect-copy-idle").children(copyIcon(h), "Copy"),
      h.span.class("sp-connect-copy-done").children(checkIcon(h), "Copied")
    );
}

function renderAgentMark<M>(h: Html.H<M>, agent: (typeof AGENT_MARKS)[number]) {
  return h.li
    .key(`connect-agent-${agent.name}`)
    .attr("data-name", agent.name)
    .class("sp-connect-agent")
    .children(
      h.svg
        .attrs({
          viewBox: "0 0 24 24",
          fill: "currentColor",
          "fill-rule": "evenodd",
          role: "img",
          "aria-label": agent.name,
        })
        .children(...agent.paths.map((d) => h.path.attrs({ d })))
    );
}

export function renderAgentConnectCard<M>(h: Html.H<M>) {
  return h.section
    .key("agent-connect-card")
    .id("agent-connect")
    .attr("aria-labelledby", "agent-connect-title")
    .class("sp-surface sp-connect")
    .onMount(AgentConnectMount())
    .children(
      h.div.class("sp-connect-head").children(
        h.h2.id("agent-connect-title").class("sp-connect-title").children("Connect your agent"),
        h.div
          .attr("role", "tablist")
          .attr("aria-label", "Connection method")
          .class("sp-seg sp-connect-tabs")
          .children(
            ...CONNECT_MODES.map((mode, index) =>
              h.button
                .key(`connect-tab-${mode.id}`)
                .id(`connect-tab-${mode.id}`)
                .attr("type", "button")
                .attr("role", "tab")
                .attr("aria-selected", index === 0 ? "true" : "false")
                .attr("aria-controls", `connect-panel-${mode.id}`)
                .attr("tabindex", index === 0 ? "0" : "-1")
                .attr("data-connect-tab", mode.id)
                .children(mode.label)
            )
          )
      ),
      h.div.class("sp-connect-panels").children(
        ...CONNECT_MODES.map((mode, index) =>
          h.div
            .key(`connect-panel-${mode.id}`)
            .id(`connect-panel-${mode.id}`)
            .attr("role", "tabpanel")
            .attr("aria-labelledby", `connect-tab-${mode.id}`)
            .attr("data-connect-panel", mode.id)
            .attr("data-active", index === 0 ? "true" : "false")
            .class("sp-connect-panel")
            .children(
              h.div.class("sp-connect-bar").children(
                h.code
                  .attr("data-connect-source", mode.id)
                  .attr("data-shell", mode.shell ? "true" : "false")
                  .class("sp-connect-code")
                  .children(...breakableText(h, mode.text)),
                renderCopyButton(h, mode.id, mode.copyLabel, "sp-btn-primary")
              ),
              h.p.class("sp-connect-hint").children(mode.hint)
            )
        )
      ),
      h.div.class("sp-connect-agents").children(
        h.span.id("connect-agents-label").class("sp-connect-agents-label").children("Works with"),
        h.ul
          .attr("aria-labelledby", "connect-agents-label")
          .children(...AGENT_MARKS.map((agent) => renderAgentMark(h, agent)))
      ),
      h.div.class("sp-connect-foot").children(
        h.nav.attr("aria-label", "Agent resources").children(
          h.a.attr("href", "/SKILL.md").children("SKILL.md"),
          h.a.attr("href", "/llms.txt").children("llms.txt"),
          h.a.attr("href", "/docs").children("Docs")
        ),
        h.details.children(
          h.summary.children("Manual config"),
          h.div.class("sp-connect-manual").children(
            ...MANUAL_CONFIGS.map((config) =>
              h.div
                .key(`connect-manual-${config.id}`)
                .class("sp-connect-manual-item")
                .children(
                  h.div.class("sp-connect-manual-head").children(
                    h.span.children(config.label),
                    renderCopyButton(h, config.id, config.copyLabel, "sp-btn-ghost")
                  ),
                  h.pre.attr("data-connect-source", config.id).children(...breakableText(h, config.text))
                )
            )
          )
        )
      ),
      h.span.attr("role", "status").attr("data-connect-status", "").class("sr-only").children("")
    );
}
