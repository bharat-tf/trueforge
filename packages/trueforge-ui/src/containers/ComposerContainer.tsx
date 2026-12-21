'use client';

import { ComposerPrimitive, useAui, useAuiState } from '@assistant-ui/react';
import { useQuery } from '@tanstack/react-query';
import { useTrueForgeAgentSpec, useTrueForgeCancel } from '@truefoundry/trueforge-assistant-ui-runtime';
import {
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type SyntheticEvent,
} from 'react';

import { useTrackAnalytics } from '../analytics/AnalyticsProvider.js';
import { AnalyticsEvents } from '../analytics/events.js';
import { withSessionProps } from '../analytics/sessionProps.js';
import { ComposerMcpMentionMenu } from '../atoms/ComposerMcpMentionMenu.js';
import {
  ComposerSkillBackdrop,
  ComposerSkillHoverCard,
  type HoveredMentionPill,
} from '../atoms/ComposerSkillOverlay.js';
import { ComposerSkillSlashMenu } from '../atoms/ComposerSkillSlashMenu.js';
import { isCatalogModelAvailable, keepsAutoModel, modelSelectionKey } from '../atoms/draft/autoModel.js';
import { DraftCatalogProvider, useDraftCatalog } from '../atoms/draft/DraftCatalogProvider.js';
import { useResolveDraftSandboxEnvironment } from '../atoms/environments/useResolveDraftSandboxEnvironment.js';
import { cn } from '../atoms/lib/cn.js';
import { PASTE_ATTACHMENT_MIN_CHARS, PASTED_TEXT_FILENAME_PREFIX } from '../constants/attachments.js';
import { useComposerBusyState } from '../hooks/useComposerBusyState.js';
import { useComposerPauseView } from '../hooks/useComposerPauseView.js';
import { useActiveSessionCanManage } from '../hooks/useResourcePermissions.js';
import { CATALOG_STALE_TIME_MS, useServerQueryClient } from '../server/queryClient.js';
import { queryKeys } from '../server/queryKeys.js';
import { useOptionalServer, useServerCapabilities } from '../server/ServerContext.js';
import { useOptionalShellMode } from '../server/ShellModeContext.js';
import type { AgentSkill, ConnectorState } from '../server/types.js';
import { SlotsProvider, useSlot, useSlotIsDefault } from '../theme/SlotsProvider.js';
import { partitionDroppedFiles } from '../utils/partitionDroppedFiles.js';
import {
  applyComposerMention,
  deleteComposerTokenAtCursor,
  detectComposerTrigger,
  filterNamedItems,
  findComposerTokens,
} from '../utils/skillSlashCommand.js';
import { ApprovalNavContainer } from './ApprovalNavContainer.js';
import { AskUserContainer } from './AskUserContainer.js';
import { ComposerAttachmentsContainer } from './AttachmentsContainer.js';
import { ComposerAssistantAgentsPickerContainer } from './ComposerAssistantAgentsPickerContainer.js';
import { CustomActionContainer } from './CustomActionContainer.js';
import { McpAuthContainer } from './McpAuthContainer.js';
import { useToasterOptional } from './ToasterContainer.js';

export type ComposerContainerProps = {
  placeholder?: string;
};

export function canSubmitComposer({
  disabled,
  hasText,
  hasAttachments,
  requiresModel,
  hasModel,
  isBlocked = false,
}: {
  disabled: boolean;
  hasText: boolean;
  hasAttachments: boolean;
  requiresModel: boolean;
  hasModel: boolean;
  isBlocked?: boolean;
}): boolean {
  return !disabled && !isBlocked && (hasText || hasAttachments) && (!requiresModel || hasModel);
}

let pastedTextCount = 0;
const EMPTY_SKILLS: AgentSkill[] = [];
const EMPTY_CONNECTORS: ConnectorState[] = [];

function ComposerBody({
  placeholder,
  connectedToBanner = false,
  sendBlockedReason,
}: {
  placeholder: string;
  /** Flatten top radius/border so pause chrome sits flush above. */
  connectedToBanner?: boolean;
  sendBlockedReason?: string;
}) {
  const ComposerShell = useSlot('ComposerShell');
  const aui = useAui();
  const server = useOptionalServer();
  const queryClient = useServerQueryClient();
  const shell = useOptionalShellMode();
  const track = useTrackAnalytics();
  const sessionId = useAuiState(s => s.threadListItem.remoteId);
  const composerText = useAuiState(s => s.composer.text);
  const hasText = composerText.trim().length > 0;
  const attachmentCount = useAuiState(s => s.composer.attachments.length);
  const hasAttachments = attachmentCount > 0;
  const hasContent = hasText || hasAttachments;
  const { agentSpec } = useTrueForgeAgentSpec();
  // Named (immutable) agents use a server-side model; only draft/mutable composers pick one here.
  const requiresModel = shell == null || (shell.mode.status === 'active' && shell.mode.isMutable);
  const hasModel = Boolean(agentSpec && modelSelectionKey(agentSpec.model).trim());
  const { isBusy, send, resetBusy } = useComposerBusyState();
  const canManageSession = useActiveSessionCanManage();
  const cancel = useTrueForgeCancel();
  const toaster = useToasterOptional();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputWrapperRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const [cursorPos, setCursorPos] = useState<number | null>(null);
  const [dismissedToken, setDismissedToken] = useState<string | null>(null);
  const [activeMentionIndex, setActiveMentionIndex] = useState(0);
  const [hoveredPill, setHoveredPill] = useState<HoveredMentionPill | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const cancellingRef = useRef(false);
  // Running/pause no longer lock the input — only session permissions do.
  const disabled = !canManageSession;

  const effectiveCursor = cursorPos ?? composerText.length;
  const triggerMatch = disabled ? null : detectComposerTrigger({ text: composerText, cursor: effectiveCursor });
  const triggerTokenKey =
    triggerMatch == null ? null : `${triggerMatch.kind}:${String(triggerMatch.start)}:${triggerMatch.query}`;
  const mentionMenuOpen = triggerMatch != null && dismissedToken !== triggerTokenKey;
  const slashMenuOpen = mentionMenuOpen && triggerMatch?.kind === 'skill';
  const mcpMenuOpen = mentionMenuOpen && triggerMatch?.kind === 'mcp';

  const skillsQuery = useQuery(
    {
      queryKey: queryKeys.catalog.skills(),
      queryFn: () => (server == null ? Promise.resolve<AgentSkill[]>([]) : server.getSkills()),
      enabled: (slashMenuOpen || composerText.includes('/')) && server != null,
      staleTime: CATALOG_STALE_TIME_MS,
    },
    queryClient,
  );
  const mcpQuery = useQuery(
    {
      queryKey: queryKeys.catalog.mcp(),
      queryFn: () => (server == null ? Promise.resolve<ConnectorState[]>([]) : server.getMcp()),
      enabled: (mcpMenuOpen || composerText.includes('@')) && server != null,
      staleTime: CATALOG_STALE_TIME_MS,
    },
    queryClient,
  );
  const allSkills = skillsQuery.data ?? EMPTY_SKILLS;
  const allConnectors = mcpQuery.data ?? EMPTY_CONNECTORS;
  const mentionTokens = useMemo(
    () => findComposerTokens({ text: composerText, skills: allSkills, connectors: allConnectors }),
    [allSkills, allConnectors, composerText],
  );
  const hasMentionPills = mentionTokens.length > 0;
  const filteredSkills = useMemo(
    () =>
      triggerMatch?.kind === 'skill' ? filterNamedItems({ items: allSkills, query: triggerMatch.query }) : EMPTY_SKILLS,
    [allSkills, triggerMatch],
  );
  const filteredConnectors = useMemo(
    () =>
      triggerMatch?.kind === 'mcp'
        ? filterNamedItems({ items: allConnectors, query: triggerMatch.query })
        : EMPTY_CONNECTORS,
    [allConnectors, triggerMatch],
  );
  const activeMenuCount = triggerMatch?.kind === 'mcp' ? filteredConnectors.length : filteredSkills.length;
  const clampedActiveIndex = activeMenuCount === 0 ? 0 : Math.min(activeMentionIndex, activeMenuCount - 1);

  const selectMention = (name: string) => {
    if (triggerMatch == null) return;
    const next = applyComposerMention({ text: composerText, match: triggerMatch, name });
    aui.composer().setText(next.text);
    setCursorPos(next.cursor);
    setDismissedToken(null);
    setActiveMentionIndex(0);
    setHoveredPill(null);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el != null) {
        el.focus();
        el.setSelectionRange(next.cursor, next.cursor);
      }
    });
  };

  const syncCursorFromEvent = (event: SyntheticEvent<HTMLTextAreaElement>) => {
    const target = event.currentTarget;
    setCursorPos(target.selectionStart);
  };

  const onInputMouseMove = (event: MouseEvent<HTMLTextAreaElement>) => {
    if (!hasMentionPills || backdropRef.current == null || inputWrapperRef.current == null) {
      if (hoveredPill != null) setHoveredPill(null);
      return;
    }
    const { clientX, clientY } = event;
    const pillEls = backdropRef.current.querySelectorAll<HTMLElement>('[data-mention-pill]');
    for (const el of pillEls) {
      const rect = el.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
        const name = el.dataset.mentionPill;
        const kind = el.dataset.mentionKind === 'mcp' ? 'mcp' : 'skill';
        const start = Number(el.dataset.mentionStart ?? '-1');
        const item =
          kind === 'mcp'
            ? allConnectors.find(entry => entry.name === name)
            : allSkills.find(entry => entry.name === name);
        if (item != null) {
          const wrapperRect = inputWrapperRef.current.getBoundingClientRect();
          const left = Math.max(0, rect.left - wrapperRect.left);
          const top = rect.top - wrapperRect.top;
          if (
            hoveredPill?.start !== start ||
            hoveredPill.name !== item.name ||
            hoveredPill.kind !== kind ||
            hoveredPill.left !== left ||
            hoveredPill.top !== top
          ) {
            setHoveredPill({
              kind,
              name: item.name,
              ...(item.description == null ? {} : { description: item.description }),
              start,
              left,
              top,
            });
          }
          return;
        }
      }
    }
    if (hoveredPill != null) setHoveredPill(null);
  };
  const canSubmit = canSubmitComposer({
    disabled,
    hasText,
    hasAttachments,
    requiresModel,
    hasModel,
    isBlocked: sendBlockedReason != null,
  });
  const shellAgent =
    shell?.mode.status === 'active' ? { agentId: shell.mode.agentId, agentName: shell.mode.agentName } : {};
  const submit = () => {
    if (!canSubmit) return;
    // Do not cancelSession here; sendTurn detaches the prior client stream.
    track(
      AnalyticsEvents.Message.SENT,
      withSessionProps(
        {
          has_text: hasText,
          has_attachments: hasAttachments,
          attachment_count: attachmentCount,
          requires_model: requiresModel,
          model: agentSpec ? modelSelectionKey(agentSpec.model) : undefined,
        },
        { sessionId, ...shellAgent },
      ),
    );
    send(() => aui.composer().send());
  };

  // assistant-ui blocks Enter while the thread is running without queue support.
  // Intercept before the primitive handler so Send can supersede a running turn.
  const onInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionMenuOpen && !event.nativeEvent.isComposing) {
      if (event.key === 'ArrowDown' && activeMenuCount > 0) {
        event.preventDefault();
        setActiveMentionIndex(prev => (prev + 1) % activeMenuCount);
        return;
      }
      if (event.key === 'ArrowUp' && activeMenuCount > 0) {
        event.preventDefault();
        setActiveMentionIndex(prev => (prev - 1 + activeMenuCount) % activeMenuCount);
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && activeMenuCount > 0) {
        const pickedName =
          triggerMatch?.kind === 'mcp'
            ? filteredConnectors[clampedActiveIndex]?.name
            : filteredSkills[clampedActiveIndex]?.name;
        if (pickedName != null) {
          event.preventDefault();
          selectMention(pickedName);
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        setDismissedToken(triggerTokenKey);
        return;
      }
    }

    if (
      hasMentionPills &&
      !event.nativeEvent.isComposing &&
      (event.key === 'Backspace' || event.key === 'Delete') &&
      event.currentTarget.selectionStart === event.currentTarget.selectionEnd
    ) {
      const deleted = deleteComposerTokenAtCursor({
        text: composerText,
        cursor: event.currentTarget.selectionStart,
        key: event.key,
        skills: allSkills,
        connectors: allConnectors,
      });
      if (deleted != null) {
        event.preventDefault();
        aui.composer().setText(deleted.text);
        setCursorPos(deleted.cursor);
        setHoveredPill(null);
        requestAnimationFrame(() => {
          const el = inputRef.current;
          if (el != null) {
            el.setSelectionRange(deleted.cursor, deleted.cursor);
          }
        });
        return;
      }
    }

    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    if (!canSubmit) return;
    event.preventDefault();
    submit();
  };

  // When a huge text is pasted, we stage it as a text/plain attachment so the textarea stays usable.
  const onInputPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (event.clipboardData.files.length > 0) return;
    const text = event.clipboardData.getData('text/plain');
    if (text.length <= PASTE_ATTACHMENT_MIN_CHARS) return;
    event.preventDefault();
    pastedTextCount += 1;
    const file = new File([text], `${PASTED_TEXT_FILENAME_PREFIX}${String(pastedTextCount)}.txt`, {
      type: 'text/plain',
    });
    void aui
      .composer()
      .addAttachment(file)
      .catch((error: unknown) => {
        toaster?.showError(error);
      });
  };

  return (
    <>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        onChange={event => {
          const files = event.target.files;
          if (files) {
            track(
              AnalyticsEvents.Attachment.PICKED,
              withSessionProps({ file_count: files.length }, { sessionId, ...shellAgent }),
            );
            for (const file of files) {
              void aui
                .composer()
                .addAttachment(file)
                .catch((error: unknown) => {
                  toaster?.showError(error);
                });
            }
          }
          event.target.value = '';
        }}
      />
      <ComposerPrimitive.AttachmentDropzone
        disabled={disabled}
        data-slot="aui_composer-attachment-dropzone"
        className="w-full rounded-[0.75rem] transition-[box-shadow] data-[dragging=true]:ring-focus-ring/20 data-[dragging=true]:ring-3"
        onDropCapture={event => {
          if (disabled) return;
          const dataTransfer = event.dataTransfer;
          if (dataTransfer == null) return;
          const { files, rejectedDirectoryCount } = partitionDroppedFiles(dataTransfer);
          if (rejectedDirectoryCount > 0) {
            toaster?.showError(new Error('Folders cannot be attached. Attach individual files instead.'));
          }
          // Do not preventDefault: the primitive clears drag state and adds files;
          // trueForgeAttachmentAdapter rejects directory File objects.
          if (files.length === 0) return;
          track(
            AnalyticsEvents.Attachment.PICKED,
            withSessionProps({ file_count: files.length }, { sessionId, ...shellAgent }),
          );
        }}
      >
        <ComposerPrimitive.Root
          data-slot="aui_composer-root"
          className="relative w-full"
          onSubmit={event => {
            // Suppresses the primitive's own send so submits route through the busy-state wrapper.
            event.preventDefault();
            submit();
          }}
        >
          {slashMenuOpen && triggerMatch != null ? (
            <ComposerSkillSlashMenu
              skills={filteredSkills}
              totalSkillCount={allSkills.length}
              query={triggerMatch.query}
              loading={skillsQuery.isPending}
              activeIndex={clampedActiveIndex}
              onActiveIndexChange={setActiveMentionIndex}
              onSelect={skill => selectMention(skill.name)}
            />
          ) : null}
          {mcpMenuOpen && triggerMatch != null ? (
            <ComposerMcpMentionMenu
              connectors={filteredConnectors}
              totalCount={allConnectors.length}
              query={triggerMatch.query}
              loading={mcpQuery.isPending}
              activeIndex={clampedActiveIndex}
              onActiveIndexChange={setActiveMentionIndex}
              onSelect={connector => selectMention(connector.name)}
            />
          ) : null}
          <ComposerShell
            className={
              connectedToBanner
                ? // Banner owns the top accent; composer keeps its normal chrome without a shared blue frame.
                  'rounded-t-none border-t-0 focus-within:ring-0'
                : undefined
            }
            attachments={<ComposerAttachmentsContainer />}
            input={
              <div ref={inputWrapperRef} className="relative w-full">
                {hasMentionPills ? (
                  <ComposerSkillBackdrop
                    text={composerText}
                    tokens={mentionTokens}
                    hoveredStart={mentionMenuOpen ? null : (hoveredPill?.start ?? null)}
                    backdropRef={backdropRef}
                  />
                ) : null}
                {hoveredPill != null && hasMentionPills && !mentionMenuOpen ? (
                  <ComposerSkillHoverCard hovered={hoveredPill} />
                ) : null}
                <ComposerPrimitive.Input
                  ref={inputRef}
                  data-slot="aui_composer-input"
                  placeholder={placeholder}
                  disabled={disabled}
                  submitMode="enter"
                  onKeyDown={onInputKeyDown}
                  onKeyUp={syncCursorFromEvent}
                  onClick={syncCursorFromEvent}
                  onSelect={syncCursorFromEvent}
                  onMouseMove={onInputMouseMove}
                  onMouseLeave={() => setHoveredPill(null)}
                  onScroll={event => {
                    if (backdropRef.current != null) {
                      backdropRef.current.scrollTop = event.currentTarget.scrollTop;
                    }
                  }}
                  onChange={event => {
                    setCursorPos(event.currentTarget.selectionStart);
                    setActiveMentionIndex(0);
                    setHoveredPill(null);
                  }}
                  onPaste={onInputPaste}
                  aria-label="Message input"
                  className={cn(
                    'placeholder:text-text-secondary/80 relative max-h-[10lh] min-h-10 w-full resize-none overflow-y-auto rounded-lg border-none bg-transparent px-2 py-1 text-base leading-normal shadow-none outline-none disabled:cursor-not-allowed',
                    hasMentionPills ? 'caret-text-primary text-transparent' : 'text-text-primary',
                  )}
                />
              </div>
            }
            disabled={disabled}
            canSubmit={canSubmit}
            hasContent={hasContent}
            isRunning={isBusy}
            isCancelling={isCancelling}
            blockedReason={sendBlockedReason}
            onSubmit={submit}
            onCancel={
              canManageSession
                ? () => {
                    if (cancellingRef.current) return;
                    cancellingRef.current = true;
                    setIsCancelling(true);
                    track(AnalyticsEvents.Message.CANCELLED, withSessionProps(undefined, { sessionId, ...shellAgent }));
                    resetBusy();
                    void cancel()
                      .catch(() => undefined)
                      .finally(() => {
                        cancellingRef.current = false;
                        setIsCancelling(false);
                      });
                  }
                : undefined
            }
            onAttach={canManageSession ? () => fileInputRef.current?.click() : undefined}
          />
        </ComposerPrimitive.Root>
      </ComposerPrimitive.AttachmentDropzone>
    </>
  );
}

function MutableDraftComposer({
  placeholder,
  connectedToBanner = false,
}: {
  placeholder: string;
  connectedToBanner?: boolean;
}) {
  const { pending: sandboxPending } = useResolveDraftSandboxEnvironment();
  const { agentSpec } = useTrueForgeAgentSpec();
  const { models, loaded, loading, modelsSettled } = useDraftCatalog();
  const capabilities = useServerCapabilities();
  const modelKey = agentSpec ? modelSelectionKey(agentSpec.model).trim() : '';
  const hasModel = modelKey.length > 0;
  // A saved chat can still name a model the catalog dropped. Send stays off until the user picks one,
  // instead of rewriting the spec (and PATCHing the session) on open.
  const modelUnavailable =
    modelsSettled &&
    models.length > 0 &&
    hasModel &&
    !isCatalogModelAvailable({
      modelKey,
      models,
      isAutoModelKept: keepsAutoModel(capabilities),
    });
  const sendBlockedReason =
    !hasModel && (!loaded || loading)
      ? 'Loading models…'
      : modelUnavailable
        ? 'Select an available model'
        : sandboxPending
          ? 'Loading environment…'
          : undefined;

  return (
    <ComposerBody
      placeholder={placeholder}
      connectedToBanner={connectedToBanner}
      sendBlockedReason={sendBlockedReason}
    />
  );
}

function ComposerWithOptionalDraft({
  placeholder,
  connectedToBanner = false,
}: {
  placeholder: string;
  connectedToBanner?: boolean;
}) {
  const shell = useOptionalShellMode();
  const parentLeftSection = useSlot('ComposerLeftSection');
  const parentRightSection = useSlot('ComposerRightSection');
  const usesDefaultLeftSection = useSlotIsDefault('ComposerLeftSection');
  const usesDefaultRightSection = useSlotIsDefault('ComposerRightSection');
  const DraftComposerLeftSection = useSlot('DraftComposerLeftSection');
  const DraftComposerRightSection = useSlot('DraftComposerRightSection');
  const canMutateSpec = shell?.mode.status === 'active' && shell.mode.isMutable;

  if (canMutateSpec) {
    return (
      <DraftCatalogProvider>
        <SlotsProvider
          overrides={{
            ComposerLeftSection: usesDefaultLeftSection ? DraftComposerLeftSection : parentLeftSection,
            ComposerRightSection: usesDefaultRightSection ? DraftComposerRightSection : parentRightSection,
          }}
        >
          <MutableDraftComposer placeholder={placeholder} connectedToBanner={connectedToBanner} />
        </SlotsProvider>
      </DraftCatalogProvider>
    );
  }

  return <ComposerBody placeholder={placeholder} connectedToBanner={connectedToBanner} />;
}

function ComposerWithAssistantPicker({
  placeholder,
  connectedToBanner = false,
}: {
  placeholder: string;
  connectedToBanner?: boolean;
}) {
  return (
    <div className="flex w-full flex-col gap-2">
      <ComposerAssistantAgentsPickerContainer />
      <ComposerWithOptionalDraft placeholder={placeholder} connectedToBanner={connectedToBanner} />
    </div>
  );
}

export function ComposerContainer({
  placeholder = 'Ask anything... (Shift+Enter for new line)',
}: ComposerContainerProps) {
  const pauseView = useComposerPauseView();
  const canManageSession = useActiveSessionCanManage();

  const pauseChrome =
    pauseView.kind === 'mcp' ? (
      <McpAuthContainer disabled={!canManageSession} />
    ) : pauseView.kind === 'custom' ? (
      <CustomActionContainer disabled={!canManageSession} />
    ) : pauseView.kind === 'ask-user' ? (
      <AskUserContainer disabled={!canManageSession} />
    ) : pauseView.kind === 'approval' ? (
      <ApprovalNavContainer />
    ) : null;

  if (pauseChrome == null) {
    return <ComposerWithAssistantPicker placeholder={placeholder} />;
  }

  // Pause stacks stay flush against the composer shell — do not insert the
  // Assistant/Agents picker between chrome and input (breaks connectedToBanner / -mt offsets).
  if (pauseView.kind === 'approval') {
    return (
      <div data-slot="aui_composer-pause" data-pause-kind={pauseView.kind} className="flex w-full flex-col">
        {pauseChrome}
        <ComposerWithOptionalDraft placeholder={placeholder} connectedToBanner />
      </div>
    );
  }

  if (pauseView.kind === 'mcp') {
    return (
      <div data-slot="aui_composer-pause" data-pause-kind={pauseView.kind} className="relative flex w-full flex-col">
        <div className="pb-2">{pauseChrome}</div>
        <div className="relative z-10 -mt-3">
          <ComposerWithOptionalDraft placeholder={placeholder} />
        </div>
      </div>
    );
  }

  return (
    <div data-slot="aui_composer-pause" data-pause-kind={pauseView.kind} className="flex w-full flex-col">
      {pauseChrome}
      <div className="relative z-10 -mt-1">
        <ComposerWithOptionalDraft placeholder={placeholder} />
      </div>
    </div>
  );
}
