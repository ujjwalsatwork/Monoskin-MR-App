import React, { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList,
  TouchableOpacity, TextInput, Platform, ActivityIndicator,
  RefreshControl, Alert,
} from 'react-native';
import { useSelector, useDispatch } from 'react-redux';
import { RootState, AppDispatch } from '@/redux/store';
import { fetchMyProfile } from '@/redux/slices/profileSlice';
import { COLORS } from '@/constants/colors';
import { openEmailAddress, openPhoneNumber } from '@/utils/externalLinks';
import { FONTS } from '@/constants/fonts';
import Header from '@/components/common/Header';
import { SearchIcon, PhoneIconOutline, EmailIcon, PlayIcon } from '@/assets/images';
import Svg, { Path } from 'react-native-svg';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppStackParamList } from '@/navigation/types';
import apiClient from '@/services/apiClient';
import { useStartVisit } from '@/hooks/useStartVisit';
import { LeadDraft } from '@/services/leadDraftStorage';
import { shortReasonForKind } from '@/services/apiError';
import {
  discardLeadDraft,
  retryLeadDraft,
  selectDraftsSyncing,
  selectLastSyncSummary,
  selectDraftOwnerId,
  selectLeadDrafts,
  syncLeadDrafts,
  syncSummaryConsumed,
} from '@/redux/slices/leadDraftSlice';
import {
  LeadFormSnapshot,
  clearLeadForm,
  listUnfinishedNewLeads,
} from '@/services/leadFormAutosave';

type NavProp = NativeStackNavigationProp<AppStackParamList>;

/* ─── Types ──────────────────────────────────────────────────────── */
type Lead = {
  id: number;
  code: string;
  leadType: 'doctor' | 'pharmacy';
  name: string;
  clinic: string;
  city: string;
  phone: string | null;
  email: string | null;
  stage: string;
  priority: string;
  source: string | null;
  assignedMRId: number | null;
  nextFollowUp: string | null;
  createdAt: string;
};

const STAGE_COLORS: Record<string, { bg: string; color: string }> = {
  New:         { bg: '#F0F0F0', color: '#666666' },
  Contacted:   { bg: '#E8EEF9', color: COLORS.buttonBlue },
  Qualified:   { bg: '#FFF3E0', color: '#E65100' },
  Proposal:    { bg: '#E8F5E9', color: '#2E7D32' },
  Negotiation: { bg: '#FDE8FF', color: '#7B1FA2' },
  'Sent to MR':{ bg: '#E3F2FD', color: '#1565C0' },
  Converted:   { bg: '#E8F5E9', color: '#2E7D32' },
  Lost:        { bg: '#FDECEA', color: '#C62828' },
};

const PRIORITY_COLORS: Record<string, { bg: string; color: string }> = {
  High:   { bg: '#FDECEA', color: '#C62828' },
  Medium: { bg: '#FFF3E0', color: '#E65100' },
  Low:    { bg: '#F0F0F0', color: '#666666' },
};

const PIPELINE_STAGES = [
  'New', 'Contacted', 'Qualified', 'Proposal', 'Negotiation', 'Sent to MR', 'Converted'
];

/* ─── Lead Card ──────────────────────────────────────────────────── */
const LeadCard = ({ item }: { item: Lead }) => {
  const stageStyle = STAGE_COLORS[item.stage] ?? { bg: '#F0F0F0', color: '#666666' };
  const priorityStyle = PRIORITY_COLORS[item.priority] ?? { bg: '#F0F0F0', color: '#666666' };
  const navigation = useNavigation<NavProp>();
  const { start: startVisit, getTargetState } = useStartVisit();
  const visitState = getTargetState('LEAD', item.id);

  let currentIndex = PIPELINE_STAGES.findIndex(s => s.toLowerCase() === item.stage.toLowerCase());

  return (
    <View style={styles.card}>
      {/* Top row */}
      <View style={styles.cardTop}>
        <View style={styles.cardTitleBlock}>
          <Text style={styles.leadName}>{item.name}</Text>
          <Text style={styles.leadCompany}>{item.clinic || item.city || '—'}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: stageStyle.bg }]}>
          <Text style={[styles.statusText, { color: stageStyle.color }]}>
            {item.stage.toUpperCase()}
          </Text>
        </View>
      </View>

      {/* Priority + city */}
      <View style={styles.metaRow}>
        <View style={[styles.priorityBadge, { backgroundColor: priorityStyle.bg }]}>
          <Text style={[styles.priorityText, { color: priorityStyle.color }]}>
            {item.priority} Priority
          </Text>
        </View>
        {item.city ? (
          <>
            <Text style={styles.dot}> • </Text>
            <Text style={styles.lastContact}>{item.city}</Text>
          </>
        ) : null}
      </View>

      {/* Pipeline */}
      <View style={styles.pipelineContainer}>
        {/* <Text style={styles.pipelineTitle}>PIPELINE STAGE</Text> */}
        <View style={styles.pipelineNodesRow}>
          {PIPELINE_STAGES.map((stage, index) => {
            const isCompleted = index < currentIndex;
            const isActive = index === currentIndex;
            const isVisibleLabel = index === 0 || index === currentIndex || index === PIPELINE_STAGES.length - 1;

            return (
              <React.Fragment key={stage}>
                <View style={styles.pipelineNodeWrapper}>
                  {isActive ? (
                    <View style={styles.pipelineActiveNodeOuter}>
                      <View style={styles.pipelineActiveNodeInner}>
                        <Text style={styles.pipelineActiveNodeText}>{index + 1}</Text>
                      </View>
                    </View>
                  ) : isCompleted ? (
                    <View style={styles.pipelineCompletedNode}>
                      <Svg width="10" height="7" viewBox="0 0 14 10" fill="none">
                        <Path d="M1 5L5 9L13 1" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                      </Svg>
                    </View>
                  ) : (
                    <View style={styles.pipelineFutureNode}>
                      <Text style={styles.pipelineFutureNodeText}>{index + 1}</Text>
                    </View>
                  )}

                  {isVisibleLabel && (
                    <View style={[
                      styles.pipelineLabelContainer,
                      { left: -28, alignItems: 'center', justifyContent: 'center' }
                    ]}>
                      <Text style={[
                        styles.pipelineLabelText,
                        isActive && styles.pipelineLabelTextActive
                      ]} numberOfLines={1}>
                        {stage}
                      </Text>
                    </View>
                  )}
                </View>

                {index < PIPELINE_STAGES.length - 1 && (
                  <View style={[
                    styles.pipelineLine,
                    isCompleted ? styles.pipelineLineCompleted : styles.pipelineLineFuture
                  ]} />
                )}
              </React.Fragment>
            );
          })}
        </View>
      </View>

      <View style={styles.divider} />

      {/* Actions row */}
      <View style={styles.actionsRow}>
        <View style={styles.iconBtns}>
          <TouchableOpacity
            style={styles.iconBtn}
            activeOpacity={0.8}
            onPress={() => { openPhoneNumber(item.phone); }}
          >
            <PhoneIconOutline width={20} height={20} stroke={COLORS.white} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconBtn}
            activeOpacity={0.8}
            onPress={() => { openEmailAddress(item.email); }}
          >
            <EmailIcon width={20} height={20} stroke={COLORS.white} />
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={[
            styles.startVisitBtn,
            visitState === 'active-elsewhere' && styles.startVisitBtnDimmed,
          ]}
          activeOpacity={0.85}
          onPress={() =>
            startVisit({
              visitType: 'LEAD',
              targetId: item.id,
              name: item.name,
              subtitle: item.clinic || item.city || undefined,
              category: item.leadType === 'pharmacy' ? 'Pharmacies' : 'Doctors',
            })
          }
        >
          <PlayIcon width={16} height={16} />
          <Text style={styles.startVisitBtnText}>
            {visitState === 'active-here' ? 'Resume Visit' : 'Start Visit'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => navigation.navigate('LeadDetails', { leadId: String(item.id) })}
        >
          <Text style={styles.detailsLink}>Details {'>'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

/* ─── Unsent drafts ──────────────────────────────────────────────── */

const formatSavedAt = (ts: number): string => {
  const d = new Date(ts);
  const today = new Date();
  const sameDay = d.toDateString() === today.toDateString();
  const time = d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}, ${time}`;
};

/**
 * One queued submission.
 *
 * Three states are shown distinctly because they mean different things to the MR:
 * `pending` needs nothing from them, `syncing` is happening right now, and
 * `failed` will NEVER clear on its own — collapsing that last one into "waiting"
 * would leave a rejected lead looking healthy forever.
 */
const DraftRow = ({
  draft, syncing, onOpen, onRetry, onDiscard,
}: {
  draft: LeadDraft;
  syncing: boolean;
  onOpen: () => void;
  onRetry: () => void;
  onDiscard: () => void;
}) => {
  const failed = draft.status === 'failed';
  const inFlight = syncing && draft.status !== 'failed';

  return (
    <View style={[styles.draftCard, failed ? styles.draftCardFailed : styles.draftCardPending]}>
      <View style={styles.draftTop}>
        <View style={styles.draftTextBlock}>
          <Text style={styles.draftName} numberOfLines={1}>{draft.displayName}</Text>
          <Text style={[styles.draftStatus, failed && styles.draftStatusFailed]} numberOfLines={2}>
            {inFlight
              ? 'Submitting now…'
              : failed
                ? `Needs your attention — ${draft.lastErrorMessage || shortReasonForKind(draft.lastErrorKind)}`
                : `Waiting to sync · saved ${formatSavedAt(draft.createdAt)}`}
          </Text>
        </View>
        {inFlight
          ? <ActivityIndicator size="small" color={COLORS.buttonBlue} />
          : <View style={[styles.draftDot, failed && styles.draftDotFailed]} />}
      </View>

      {!inFlight && (
        <View style={styles.draftActions}>
          <TouchableOpacity onPress={onOpen} style={styles.draftAction}>
            <Text style={styles.draftActionText}>{failed ? 'Review & fix' : 'View'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onRetry} style={styles.draftAction}>
            <Text style={styles.draftActionText}>Retry now</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onDiscard} style={styles.draftAction}>
            <Text style={[styles.draftActionText, styles.draftDiscard]}>Discard</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

/* ─── Screen ─────────────────────────────────────────────────────── */
const LeadsScreen = () => {
  const navigation = useNavigation<NavProp>();
  const dispatch = useDispatch<AppDispatch>();
  const currentUserId = useSelector((state: RootState) => state.profile.data?.id);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState<'Doctors' | 'Pharmacies'>('Doctors');
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const drafts = useSelector(selectLeadDrafts);
  const draftsSyncing = useSelector(selectDraftsSyncing);
  const lastSyncSummary = useSelector(selectLastSyncSummary);
  const ownerId = useSelector(selectDraftOwnerId);

  // A lead the MR was typing when Android killed the app (or that they left
  // mid-way): offered back here, so it is never silently lost.
  const [unfinished, setUnfinished] = useState<LeadFormSnapshot[]>([]);
  const loadUnfinished = useCallback(async () => {
    setUnfinished(await listUnfinishedNewLeads(ownerId));
  }, [ownerId]);

  const fetchLeads = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await apiClient.get<Lead[]>('/leads');
      setLeads(res.data);
    } catch {
      // silently fail — list stays empty
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!currentUserId) dispatch(fetchMyProfile());
      fetchLeads();
      // Opening this screen is one of the moments an MR is most likely to have
      // regained signal, and it is where they come to check on a queued lead —
      // so try to drain the queue before they have to ask for it.
      dispatch(syncLeadDrafts());
      loadUnfinished();
    }, [fetchLeads, currentUserId, dispatch, loadUnfinished])
  );

  const visibleUnfinished = unfinished.filter(u =>
    activeTab === 'Doctors' ? u.leadType === 'doctor' : u.leadType === 'pharmacy'
  );

  const discardUnfinished = async (snap: LeadFormSnapshot) => {
    await clearLeadForm(ownerId, snap.formKey);
    loadUnfinished();
  };

  // Discarding throws away what the MR typed and cannot be undone, so ask first.
  const confirmDiscard = (name: string, onConfirm: () => void) => {
    Alert.alert(
      'Discard lead?',
      `Are you sure you want to discard "${name}"? The details you entered will be permanently deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onConfirm },
      ],
      { cancelable: true },
    );
  };

  // Drafts for the tab being viewed. A doctor lead queued from the Doctors tab
  // must not surface under Pharmacies.
  const visibleDrafts = drafts.filter(d =>
    activeTab === 'Doctors' ? d.leadType === 'doctor' : d.leadType === 'pharmacy'
  );

  const openDraft = (draft: LeadDraft) => {
    // Reopens the form on the stored payload AND the stored `code`, so resubmitting
    // resolves to the lead the server may already hold rather than a duplicate.
    if (draft.leadType === 'pharmacy') {
      navigation.navigate('AddPharmacyLead', { draftId: draft.draftId });
    } else {
      navigation.navigate('AddDoctorLead', { draftId: draft.draftId });
    }
  };

  /**
   * Header shared by both tabs: the "it landed" confirmation, then any drafts.
   *
   * A count that silently drops to zero is not confirmation — an MR looking at
   * another screen when the queue drained would never learn it worked.
   */
  const listHeader = (
    <View>
      {lastSyncSummary && lastSyncSummary.submitted > 0 && (
        <TouchableOpacity
          style={styles.syncBanner}
          activeOpacity={0.8}
          onPress={() => dispatch(syncSummaryConsumed())}
        >
          <Text style={styles.syncBannerText}>
            {lastSyncSummary.submitted === 1
              ? '1 saved lead was submitted.'
              : `${lastSyncSummary.submitted} saved leads were submitted.`}
          </Text>
          <Text style={styles.syncBannerDismiss}>Dismiss</Text>
        </TouchableOpacity>
      )}

      {visibleUnfinished.map(snap => (
        <View key={snap.formKey} style={[styles.draftCard, styles.draftCardPending, styles.unfinishedCard]}>
          <View style={styles.draftTop}>
            <View style={styles.draftTextBlock}>
              <Text style={styles.draftName} numberOfLines={1}>{snap.displayName}</Text>
              <Text style={styles.draftStatus} numberOfLines={2}>
                {`Unfinished — not saved yet · last edited ${formatSavedAt(snap.savedAt)}`}
              </Text>
            </View>
          </View>
          <View style={styles.draftActions}>
            <TouchableOpacity
              style={styles.draftAction}
              onPress={() =>
                snap.leadType === 'pharmacy'
                  ? navigation.navigate('AddPharmacyLead')
                  : navigation.navigate('AddDoctorLead')
              }
            >
              <Text style={styles.draftActionText}>Continue</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.draftAction} onPress={() => confirmDiscard(snap.displayName, () => discardUnfinished(snap))}>
              <Text style={[styles.draftActionText, styles.draftDiscard]}>Discard</Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}

      {visibleDrafts.length > 0 && (
        <View style={styles.draftSection}>
          <Text style={styles.draftSectionTitle}>
            NOT SUBMITTED YET ({visibleDrafts.length})
          </Text>
          {/* Anything needing the MR sorts to the top. */}
          {[...visibleDrafts]
            .sort((a, b) => Number(b.status === 'failed') - Number(a.status === 'failed'))
            .map(draft => (
              <DraftRow
                key={draft.draftId}
                draft={draft}
                syncing={draftsSyncing}
                onOpen={() => openDraft(draft)}
                onRetry={() => dispatch(retryLeadDraft(draft.draftId))}
                onDiscard={() =>
                  confirmDiscard(draft.displayName, () => dispatch(discardLeadDraft(draft.draftId)))
                }
              />
            ))}
        </View>
      )}
    </View>
  );

  const filteredDoctors = leads.filter(l => {
    if (l.assignedMRId !== currentUserId) return false;
    const q = search.toLowerCase();
    const matchesSearch = (
      l.name.toLowerCase().includes(q) ||
      (l.clinic || '').toLowerCase().includes(q) ||
      (l.city || '').toLowerCase().includes(q)
    );
    if (activeTab === 'Doctors') {
      return l.leadType === 'doctor' && matchesSearch;
    } else {
      return l.leadType === 'pharmacy' && matchesSearch;
    }
  });

  return (
    <View style={styles.container}>
      <Header title="Lead CRM" showBack showNotification showProfile />

      {/* Search */}
      <View style={styles.searchWrap}>
        <View style={styles.searchBox}>
          <SearchIcon />
          <TextInput
            style={styles.searchInput}
            placeholder="Search leads by name or area..."
            placeholderTextColor={COLORS.textMuted}
            value={search}
            onChangeText={setSearch}
          />
        </View>
      </View>

      {/* Tabs */}
      <View style={styles.tabsContainer}>
        <View style={styles.tabsWrapper}>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'Doctors' && styles.tabButtonActive]}
            activeOpacity={0.8}
            onPress={() => setActiveTab('Doctors')}
          >
            <Text style={[styles.tabText, activeTab === 'Doctors' && styles.tabTextActive]}>
              Doctors
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'Pharmacies' && styles.tabButtonActive]}
            activeOpacity={0.8}
            onPress={() => setActiveTab('Pharmacies')}
          >
            <Text style={[styles.tabText, activeTab === 'Pharmacies' && styles.tabTextActive]}>
              Pharmacies
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {activeTab === 'Doctors' ? (
        loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={COLORS.buttonBlue} />
          </View>
        ) : (
          <FlatList
            data={filteredDoctors}
            keyExtractor={i => String(i.id)}
            renderItem={({ item }) => <LeadCard item={item} />}
            style={styles.list}
            contentContainerStyle={[
              styles.listContent,
              // Drafts render in the header, so the list is only "empty" when there
              // is nothing at all to show — otherwise the centring fights the rows.
              filteredDoctors.length === 0 && visibleDrafts.length === 0 && visibleUnfinished.length === 0 && styles.listEmpty,
            ]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => fetchLeads(true)}
                tintColor={COLORS.buttonBlue}
              />
            }
            ListHeaderComponent={listHeader}
            ListEmptyComponent={
              visibleDrafts.length > 0 || visibleUnfinished.length > 0 ? null : (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyText}>
                    {search ? 'No leads match your search.' : `No ${activeTab.toLowerCase()} leads yet. Add your first lead!`}
                  </Text>
                </View>
              )
            }
          />
        )
      ) : (
        /* Pharmacies tab */
        loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={COLORS.buttonBlue} />
          </View>
        ) : (
          <FlatList
            data={filteredDoctors}
            keyExtractor={i => String(i.id)}
            renderItem={({ item }) => <LeadCard item={item} />}
            style={styles.list}
            contentContainerStyle={[
              styles.listContent,
              // Drafts render in the header, so the list is only "empty" when there
              // is nothing at all to show — otherwise the centring fights the rows.
              filteredDoctors.length === 0 && visibleDrafts.length === 0 && visibleUnfinished.length === 0 && styles.listEmpty,
            ]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => fetchLeads(true)}
                tintColor={COLORS.buttonBlue}
              />
            }
            ListHeaderComponent={listHeader}
            ListEmptyComponent={
              visibleDrafts.length > 0 || visibleUnfinished.length > 0 ? null : (
                <View style={styles.emptyState}>
                  <Text style={styles.emptyText}>
                    {search ? 'No leads match your search.' : `No ${activeTab.toLowerCase()} leads yet. Add your first lead!`}
                  </Text>
                </View>
              )
            }
          />
        )
      )}

      {/* Fixed Bottom Button */}
      <View style={styles.fixedBottomContainer}>
        <Text style={styles.addTitle}>ADD LEADS</Text>
        <TouchableOpacity
          style={styles.addBtn}
          activeOpacity={0.85}
          onPress={() =>
            activeTab === 'Doctors'
              ? navigation.navigate('AddDoctorLead')
              : navigation.navigate('AddPharmacyLead')
          }
        >
          <Text style={styles.addBtnText}>
            {activeTab === 'Doctors' ? '+ Add Doctor Lead' : '+ Add Pharmacy Lead'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

/* ─── Styles ─────────────────────────────────────────────────────── */
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.white },

  searchWrap: { paddingHorizontal: 16, paddingVertical: 12 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 28,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === 'ios' ? 10 : 6,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.regular,
    color: COLORS.textDark,
    padding: 0,
  },

  list: { flex: 1 },
  listContent: { paddingHorizontal: 16, gap: 14, paddingBottom: 24 },
  listEmpty: { flexGrow: 1 },

  centered: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyState: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 60 },
  emptyText: {
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.regular,
    color: COLORS.textMuted,
    textAlign: 'center',
  },

  /* ── Unsent drafts ─────────────────────────────────────────────── */
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#E2EFE8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 12,
  },
  syncBannerText: {
    flex: 1,
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.medium,
    color: COLORS.success,
  },
  syncBannerDismiss: {
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.bold,
    color: COLORS.success,
    marginLeft: 12,
  },
  draftSection: {
    marginBottom: 14,
  },
  draftSectionTitle: {
    fontSize: FONTS.size.xs,
    fontFamily: FONTS.family.bold,
    color: COLORS.textMuted,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  draftCard: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 10,
  },
  unfinishedCard: {
    backgroundColor: '#EEF2FF',
    borderColor: '#D0D7F5',
  },
  draftCardPending: {
    backgroundColor: '#FDF6EC',
    borderColor: '#E7C79A',
  },
  draftCardFailed: {
    backgroundColor: '#FBEAE8',
    borderColor: '#E2A9A3',
  },
  draftTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  draftTextBlock: {
    flex: 1,
    paddingRight: 10,
  },
  draftName: {
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.bold,
    color: COLORS.textDark,
  },
  draftStatus: {
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.regular,
    color: '#8A5A1B',
    marginTop: 2,
  },
  draftStatusFailed: {
    color: COLORS.error,
  },
  draftDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginTop: 5,
    backgroundColor: '#B45309',
  },
  draftDotFailed: {
    backgroundColor: COLORS.error,
  },
  draftActions: {
    flexDirection: 'row',
    marginTop: 10,
    gap: 18,
  },
  draftAction: {
    paddingVertical: 2,
  },
  draftActionText: {
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.bold,
    color: COLORS.buttonBlue,
  },
  draftDiscard: {
    color: COLORS.textMuted,
  },

  card: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 14,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  cardTitleBlock: { flex: 1, marginRight: 8 },
  leadName: {
    fontSize: FONTS.size.lg,
    fontFamily: FONTS.family.bold,
    color: COLORS.textDark,
    marginBottom: 2,
  },
  leadCompany: {
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.regular,
    color: COLORS.textSecondary,
  },
  statusBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  statusText: {
    fontSize: FONTS.size.xs,
    fontFamily: FONTS.family.bold,
    letterSpacing: 0.4,
  },

  metaRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  priorityBadge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  priorityText: { fontSize: FONTS.size.xs, fontFamily: FONTS.family.semibold },
  dot: { color: COLORS.textMuted, fontSize: FONTS.size.sm },
  lastContact: {
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.regular,
    color: COLORS.textSecondary,
  },

  divider: { height: 1, backgroundColor: COLORS.border, marginBottom: 12 },

  pipelineContainer: {
    marginTop: 8,
    marginBottom: 16,
  },
  pipelineTitle: {
    fontSize: 11,
    fontFamily: FONTS.family.bold,
    color: '#6A7185',
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  pipelineNodesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 20,
  },
  pipelineNodeWrapper: {
    width: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  pipelineActiveNodeOuter: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#D5DDF2',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.white,
  },
  pipelineActiveNodeInner: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: COLORS.buttonBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pipelineActiveNodeText: {
    color: COLORS.white,
    fontSize: 9,
    fontFamily: FONTS.family.bold,
  },
  pipelineCompletedNode: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#8898D0',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pipelineFutureNode: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#F3F4F6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  pipelineFutureNodeText: {
    color: '#9CA3AF',
    fontSize: 9,
    fontFamily: FONTS.family.bold,
  },
  pipelineLine: {
    flex: 1,
    height: 2,
    marginHorizontal: 2,
    zIndex: 1,
  },
  pipelineLineCompleted: {
    backgroundColor: '#8898D0',
  },
  pipelineLineFuture: {
    backgroundColor: '#F3F4F6',
  },
  pipelineLabelContainer: {
    position: 'absolute',
    top: 28,
    width: 80,
  },
  pipelineLabelText: {
    fontSize: 8,
    fontFamily: FONTS.family.regular,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  pipelineLabelTextActive: {
    color: COLORS.buttonBlue,
    fontFamily: FONTS.family.semibold,
  },

  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  iconBtns: { flexDirection: 'row', gap: 10 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.buttonBlue,
    justifyContent: 'center',
    alignItems: 'center',
  },
  startVisitBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 10,
    // marginHorizontal: 30,
    marginRight: 30,
    marginLeft: 10,
    gap: 6,
    backgroundColor: COLORS.buttonBlue,
  },
  startVisitBtnText: {
    color: COLORS.white,
    fontSize: FONTS.size.sm,
    fontFamily: FONTS.family.semibold,
  },
  // Dimmed but still tappable: the tap explains why it's locked and offers a
  // route back to the running visit, which a dead disabled button cannot.
  startVisitBtnDimmed: {
    opacity: 0.45,
  },
  detailsLink: {
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.semibold,
    color: COLORS.buttonBlue,
  },

  tabsContainer: { paddingHorizontal: 16, paddingBottom: 12 },
  tabsWrapper: {
    flexDirection: 'row',
    backgroundColor: '#F5F5F5',
    borderRadius: 28,
    padding: 4,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 24,
  },
  tabButtonActive: { backgroundColor: COLORS.buttonBlue },
  tabText: {
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.semibold,
    color: COLORS.textSecondary,
  },
  tabTextActive: { color: COLORS.white },

  fixedBottomContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: Platform.OS === 'ios' ? 24 : 16,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  addTitle: {
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.bold,
    color: COLORS.textDark,
    letterSpacing: 0.4,
    marginBottom: 12,
  },
  addBtn: {
    backgroundColor: COLORS.buttonBlue,
    borderRadius: 28,
    height: 52,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addBtnText: {
    fontSize: FONTS.size.md,
    fontFamily: FONTS.family.bold,
    color: COLORS.white,
  },
});

export default LeadsScreen;
