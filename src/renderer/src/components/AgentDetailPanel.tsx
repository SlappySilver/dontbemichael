import { CapabilitiesTab } from './CapabilitiesTab';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PtyTerminalView } from './PtyTerminalView';
import { terminalInstanceKey } from './terminalRecovery';
import { MessageQueueComposer } from './MessageQueueComposer';
import { CommandCenterPanel, MemoryTab } from './CommandCenterPanel';
import { SidebarTabs } from './SidebarTabs';
import { ThreadsPanel } from './ThreadsPanel';
import { ProfileTab } from './ProfileTab';
import { AgentControlStrip } from './AgentControlStrip';
import { ClearedBanner } from './ClearedBanner';
import { EditAgentModal } from './EditAgentModal';
import { useStore, type Agent } from '@/store/store';
import { usePtyParser } from '@/hooks/usePtyParser';
import { OneOnOneLine, OwnerViaMichaelBar } from './OwnerViaMichaelBar';
import { PanelCard, PanelHeader } from '@/shell/PanelChrome';
import { roleOf } from '@/scene/studio/layout';
import { SilentPanelLine } from './SilentEngine';
import { fieldLabel } from './fieldText';

export interface AgentDetailPanelProps {
  agent: Agent;
}

export function AgentDetailPanel({ agent }: AgentDetailPanelProps) {
  const { t } = useTranslation();
  const [editOpen, setEditOpen] = useState(false);
  // Change engine on a not reporting card opens Edit here, the engine open (issue #326).
  const [editEngine, setEditEngine] = useState(false);
  // A run comparison's suggestion from Pulse, typed into What should change? once.
  const [editChange, setEditChange] = useState<string | undefined>(undefined);
  const editRequest = useStore(s => s.editAgentRequest);
  const clearEditRequest = useStore(s => s.clearEditAgentRequest);
  useEffect(() => {
    // Used once: a later visit to this panel never opens Edit by itself.
    if (editRequest && editRequest.agentId === agent.id) { setEditEngine(editRequest.engine); setEditChange(editRequest.change); setEditOpen(true); clearEditRequest(); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest?.seq]);

  const updateAgent = useStore(s => s.updateAgent);
  const sidebarTab = useStore(s => s.sidebarTab);
  const setSidebarTab = useStore(s => s.setSidebarTab);
  const isReal = !!agent.ptyId;

  const onPtyStream = usePtyParser(agent.id);

  // Michael gets the full command-center dashboard instead of the plain panel.
  if (agent.isGod) return <CommandCenterPanel agent={agent} />;


  return (
    <PanelCard>
      {/* Design v2 header (branding/DESIGN.md 7.10).  */}
      <PanelHeader
        agent={agent}
        role={roleOf(agent)}
        onEdit={() => setEditOpen(true)}
      />

      {/* #7C — the 1:1 note for live agents */}
      {isReal && <ClearedBanner agentId={agent.id} name={agent.name} />}
      {isReal && <AgentControlStrip agentId={agent.id} />}

      {/* Tabs */}
      {/* Its engine isn't reporting (issue #326, SD14): one amber line. */}
      <SilentPanelLine agentId={agent.id} name={agent.name} />
      <SidebarTabs current={sidebarTab} accent={agent.accent} onChange={setSidebarTab} />

      {/* Active tab body — fills remaining space. data-panel-body: a wide
          panel keeps its text at most 720 px across, the terminal full width. */}
      <div data-panel-body data-tab={sidebarTab} style={{ flex: 1, minHeight: 0, display: 'flex' }}>
        {sidebarTab === 'terminal' && (
          isReal && agent.ptyId ? (
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
                <PtyTerminalView
                  key={terminalInstanceKey(agent.ptyId, agent.terminalGeneration)}
                  ptyId={agent.ptyId}
                  onStreamData={onPtyStream}
                  onUserPrompt={(t) => {
                    updateAgent(agent.id, { lastPrompt: t });
                    if (t.trim().toLowerCase() === '/clear') {
                      updateAgent(agent.id, { contextTokens: 0, contextLimit: undefined, progress: 0 });
                    }
                  }}
                  embedded
                  // Team members take work from Michael; the owner types to
                  // one only in 1:1 (docs/designs/owner-talks-via-michael.md).
                  inputLocked={!agent.onHold}
                />
              </div>
              {agent.onHold ? <><OneOnOneLine agent={agent} /><MessageQueueComposer agent={agent} /></> : <OwnerViaMichaelBar agent={agent} />}
            </div>
          ) : (
            <EmptyTab title={t('agentDetail.noPty')}>
              {t('agentDetail.noPtyDesc')}
            </EmptyTab>
          )
        )}

        {sidebarTab === 'profile' && (
          <ProfileTab agent={agent} />
        )}

        {sidebarTab === 'capabilities' && (
          <CapabilitiesTab agent={agent} />
        )}

        {sidebarTab === 'messages' && (
          <ThreadsPanel agentId={agent.id} />
        )}

        {sidebarTab === 'memory' && (
          <MemoryTab key={agent.id} godId={agent.id} ownOnly />
        )}
      </div>

      {editOpen && (
        <EditAgentModal agent={agent} onClose={() => { setEditOpen(false); setEditEngine(false); setEditChange(undefined); }} engineOpen={editEngine} initialChange={editChange} />
      )}
    </PanelCard>
  );
}

function EmptyTab({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{
      flex: 1, display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      padding: 16, gap: 8
    }}>
      <div style={fieldLabel}>{title}</div>
      <p style={{
        margin: 0, fontSize: 13, textAlign: 'center', color: 'var(--cth-ink-700)',
        maxWidth: 280
      }}>{children}</p>
    </div>
  );
}
