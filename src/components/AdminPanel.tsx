import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDoc, limit, onSnapshot, query } from 'firebase/firestore';
import {
  Check,
  Loader2,
  Phone,
  Search,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BADGE_TIER_CONFIG,
  BadgeTier,
  SUPER_ADMIN_EMAIL,
  UserPublicProfile,
} from '../types/chat';
import { BLUEPRINT_LIMITS, db, formatAppError } from '../lib/firebase';
import { adminApprovePhoneVerification, grantUserVerifiedBadge, isSuperAdminEmail } from '../lib/realtimeClient';
import { VerifiedBadge, VerifiedSealSvg } from './VerifiedBadge';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';
import { Input } from './ui/input';

interface AdminPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentUser: UserPublicProfile;
  currentEmail?: string | null;
  allUsers: UserPublicProfile[];
}

const ALL_PERK_OPTIONS = [
  'Official Authority Seal',
  'Priority Mesh & TURN Relay',
  '12-Participant HD Calls',
  '8-Participant Group Calls',
  'Unlimited Groups & Communities',
  'Custom Branded Pro Card',
  'Community Host Tools',
  'Multi-Device Key Sync',
  'HD Video & Screen Share',
];

export const AdminPanel: React.FC<AdminPanelProps> = ({
  open,
  onOpenChange,
  currentUser,
  currentEmail,
  allUsers,
}) => {
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'pending_phone' | BadgeTier>('all');
  const [editingUser, setEditingUser] = useState<UserPublicProfile | null>(null);
  const [approvingPhoneUser, setApprovingPhoneUser] = useState<UserPublicProfile | null>(null);
  const [phoneToApprove, setPhoneToApprove] = useState<string>('');
  const [loadingPhoneDetails, setLoadingPhoneDetails] = useState<boolean>(false);
  const [selectedTier, setSelectedTier] = useState<BadgeTier>('gold');
  const [selectedPerks, setSelectedPerks] = useState<string[]>([]);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [directoryUsers, setDirectoryUsers] = useState<UserPublicProfile[]>([]);

  const isAuthorizedAdmin = isSuperAdminEmail(currentEmail);

  useEffect(() => {
    if (!open || !isAuthorizedAdmin) {
      setDirectoryUsers([]);
      return;
    }
    const q = query(collection(db, 'users'), limit(250));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setDirectoryUsers(snap.docs.map((d) => d.data() as UserPublicProfile));
      },
      () => {
        // fallback to allUsers prop if permission fails
      }
    );
    return () => unsub();
  }, [open, isAuthorizedAdmin]);

  const effectiveUsers = useMemo(() => {
    const byUid = new Map<string, UserPublicProfile>();
    for (const u of allUsers) byUid.set(u.uid, u);
    for (const u of directoryUsers) byUid.set(u.uid, u);
    return Array.from(byUid.values());
  }, [allUsers, directoryUsers]);

  const pendingPhoneCount = useMemo(() => {
    return effectiveUsers.filter((u) => u.phoneVerificationRequested && !u.phoneVerified).length;
  }, [effectiveUsers]);

  const stats = useMemo(() => {
    let gold = 0;
    let silver = 0;
    let blue = 0;
    let hybrid = 0;
    for (const u of effectiveUsers) {
      if (u.verifiedBadge === 'gold') gold += 1;
      else if (u.verifiedBadge === 'silver') silver += 1;
      else if (u.verifiedBadge === 'blue') blue += 1;
      if (u.accountType === 'hybrid' || u.accountType === 'enterprise') hybrid += 1;
    }
    return { total: effectiveUsers.length, gold, silver, blue, hybrid, pendingPhone: pendingPhoneCount };
  }, [effectiveUsers, pendingPhoneCount]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return effectiveUsers
      .filter((u) => {
        if (tierFilter === 'pending_phone') {
          if (!u.phoneVerificationRequested || u.phoneVerified) return false;
        } else if (tierFilter !== 'all') {
          const userTier = u.verifiedBadge || 'none';
          if (userTier !== tierFilter) return false;
        }
        if (!q) return true;
        return (
          u.displayName.toLowerCase().includes(q) ||
          u.handle.toLowerCase().includes(q) ||
          u.uid.toLowerCase().includes(q) ||
          (u.company || '').toLowerCase().includes(q) ||
          (u.role || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (tierFilter === 'pending_phone' || a.phoneVerificationRequested !== b.phoneVerificationRequested) {
          if (a.phoneVerificationRequested && !b.phoneVerificationRequested) return -1;
          if (!a.phoneVerificationRequested && b.phoneVerificationRequested) return 1;
        }
        const rank = (t?: BadgeTier) =>
          t === 'gold' ? 3 : t === 'silver' ? 2 : t === 'blue' ? 1 : 0;
        return rank(b.verifiedBadge) - rank(a.verifiedBadge) || a.displayName.localeCompare(b.displayName);
      });
  }, [effectiveUsers, search, tierFilter]);

  if (!isAuthorizedAdmin) {
    return null;
  }

  const openGrantEditor = (target: UserPublicProfile) => {
    const tier = target.verifiedBadge && target.verifiedBadge !== 'none' ? target.verifiedBadge : 'blue';
    setEditingUser(target);
    setSelectedTier(tier);
    setSelectedPerks(
      target.badgePerks && target.badgePerks.length > 0
        ? target.badgePerks
        : BADGE_TIER_CONFIG[tier].defaultPerks
    );
  };

  const openPhoneApprovalModal = async (target: UserPublicProfile) => {
    setApprovingPhoneUser(target);
    setLoadingPhoneDetails(true);
    setPhoneToApprove('');
    try {
      const snap = await getDoc(doc(db, 'users', target.uid, 'private', 'settings'));
      if (snap.exists() && snap.data()?.phoneNumber) {
        setPhoneToApprove(String(snap.data().phoneNumber));
      } else {
        setPhoneToApprove('');
      }
    } catch {
      setPhoneToApprove('');
    } finally {
      setLoadingPhoneDetails(false);
    }
  };

  const handleConfirmPhoneApproval = async () => {
    if (!approvingPhoneUser) return;
    const cleanPhone = phoneToApprove.trim();
    if (!BLUEPRINT_LIMITS.PHONE_PATTERN.test(cleanPhone)) {
      toast.error('Enter a valid E.164 mobile number (e.g. +14155552671 or +8801712345678).');
      return;
    }
    setSavingUid(approvingPhoneUser.uid);
    try {
      await adminApprovePhoneVerification(approvingPhoneUser.uid, cleanPhone);
      toast.success(`Approved mobile number ${cleanPhone} for ${approvingPhoneUser.displayName}`);
      setApprovingPhoneUser(null);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to approve phone verification'));
    } finally {
      setSavingUid(null);
    }
  };

  const handleQuickAssign = async (target: UserPublicProfile, tier: BadgeTier) => {
    setSavingUid(target.uid);
    try {
      await grantUserVerifiedBadge({
        targetUid: target.uid,
        adminUid: currentUser.uid,
        tier,
      });
      toast.success(
        tier === 'none'
          ? `Removed badge from ${target.displayName}`
          : `Granted ${BADGE_TIER_CONFIG[tier].shortLabel} to ${target.displayName}`
      );
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update verified badge'));
    } finally {
      setSavingUid(null);
    }
  };

  const handleSaveCustomGrant = async () => {
    if (!editingUser) return;
    setSavingUid(editingUser.uid);
    try {
      await grantUserVerifiedBadge({
        targetUid: editingUser.uid,
        adminUid: currentUser.uid,
        tier: selectedTier,
        customPerks: selectedPerks,
      });
      toast.success(`Updated verification & perks for ${editingUser.displayName}`);
      setEditingUser(null);
    } catch (err) {
      toast.error(formatAppError(err, 'Unable to update verification'));
    } finally {
      setSavingUid(null);
    }
  };

  const togglePerk = (perk: string) => {
    setSelectedPerks((prev) =>
      prev.includes(perk) ? prev.filter((p) => p !== perk) : [...prev, perk].slice(0, 10)
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col bg-card border-amber-500/30 p-0 overflow-hidden">
        <DialogHeader className="px-5 py-4 border-b border-border/60 shrink-0">
          <DialogTitle className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-2xl bg-amber-500/15 border border-amber-500/30 grid place-items-center">
                <VerifiedSealSvg tier="gold" className="w-5 h-5" />
              </span>
              <span>
                <span className="block text-base font-bold">Super Admin Console</span>
                <span className="block text-[11px] font-normal text-muted-foreground">
                  Locked to {SUPER_ADMIN_EMAIL} · Official Gold Authority
                </span>
              </span>
            </span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto scrollbar-thin p-5 space-y-4">
          {/* Directory Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div className="rounded-xl bg-secondary/60 border border-border p-3">
              <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-primary" /> Accounts
              </div>
              <div className="text-xl font-bold tabular-nums mt-0.5">{stats.total}</div>
            </div>
            <div
              onClick={() => setTierFilter('pending_phone')}
              className={`rounded-xl border p-3 cursor-pointer transition-colors ${
                tierFilter === 'pending_phone'
                  ? 'bg-amber-500/20 border-amber-500/50 ring-1 ring-amber-500/30'
                  : 'bg-secondary/60 border-border hover:bg-secondary'
              }`}
            >
              <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-amber-500" /> Pending Phone
              </div>
              <div className="text-xl font-bold tabular-nums mt-0.5 text-amber-600 dark:text-amber-400">
                {stats.pendingPhone}
              </div>
            </div>
            <div className="rounded-xl bg-secondary/60 border border-border p-3">
              <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <VerifiedSealSvg tier="gold" className="w-3.5 h-3.5" /> Gold
              </div>
              <div className="text-xl font-bold tabular-nums mt-0.5">{stats.gold}</div>
            </div>
            <div className="rounded-xl bg-secondary/60 border border-border p-3">
              <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <VerifiedSealSvg tier="silver" className="w-3.5 h-3.5" /> Silver
              </div>
              <div className="text-xl font-bold tabular-nums mt-0.5">{stats.silver}</div>
            </div>
            <div className="rounded-xl bg-secondary/60 border border-border p-3">
              <div className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                <VerifiedSealSvg tier="blue" className="w-3.5 h-3.5" /> Blue · Hybrid
              </div>
              <div className="text-xl font-bold tabular-nums mt-0.5">
                {stats.blue} <span className="text-xs font-normal text-muted-foreground">/ {stats.hybrid}</span>
              </div>
            </div>
          </div>

          {/* Search & Tier Filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search any account by name, @handle, company, or UID…"
                className="pl-9 h-11"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
              <button
                type="button"
                onClick={() => setTierFilter('all')}
                className={`h-11 px-3 rounded-xl text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                  tierFilter === 'all'
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-secondary/70 text-foreground hover:bg-secondary'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setTierFilter('pending_phone')}
                className={`h-11 px-3 rounded-xl text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  tierFilter === 'pending_phone'
                    ? 'bg-amber-600 text-white font-semibold'
                    : stats.pendingPhone > 0
                    ? 'bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                    : 'bg-secondary/70 text-foreground hover:bg-secondary'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Pending Phone ({stats.pendingPhone})</span>
              </button>
              {(['gold', 'silver', 'blue', 'none'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`h-11 px-3 rounded-xl text-xs font-medium capitalize transition-colors cursor-pointer shrink-0 ${
                    tierFilter === tier
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-secondary/70 text-foreground hover:bg-secondary'
                  }`}
                >
                  {tier === 'none' ? 'Unverified' : tier}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Perks Drawer for Selected Account */}
          {editingUser && (
            <div className="rounded-2xl bg-secondary/50 border border-primary/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Avatar className="w-9 h-9">
                    {editingUser.avatarUrl && (
                      <AvatarImage src={editingUser.avatarUrl} alt={editingUser.displayName} />
                    )}
                    <AvatarFallback>{editingUser.displayName.charAt(0)}</AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">{editingUser.displayName}</div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {editingUser.handle} · Configure badge &amp; perks
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="w-9 h-9 rounded-lg hover:bg-secondary grid place-items-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(['gold', 'silver', 'blue', 'none'] as const).map((tier) => (
                  <button
                    key={tier}
                    type="button"
                    onClick={() => {
                      setSelectedTier(tier);
                      setSelectedPerks(tier === 'none' ? [] : BADGE_TIER_CONFIG[tier].defaultPerks);
                    }}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      selectedTier === tier
                        ? 'border-primary bg-primary/15 text-foreground ring-2 ring-primary/30'
                        : 'border-border bg-background/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {tier !== 'none' && <VerifiedBadge tier={tier} size="xs" />}
                    <span className="capitalize">{tier === 'none' ? 'Revoke' : tier}</span>
                  </button>
                ))}
              </div>

              {selectedTier !== 'none' && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-primary" /> Included Perks (tap to toggle)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {ALL_PERK_OPTIONS.map((perk) => {
                      const active = selectedPerks.includes(perk);
                      return (
                        <button
                          key={perk}
                          type="button"
                          onClick={() => togglePerk(perk)}
                          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg border text-left text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'border-primary/60 bg-primary/10 text-foreground font-medium'
                              : 'border-border/70 bg-background/40 text-muted-foreground'
                          }`}
                        >
                          <Check className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-primary' : 'opacity-25'}`} />
                          <span className="truncate">{perk}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <Button variant="ghost" size="sm" onClick={() => setEditingUser(null)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="bg-primary hover:bg-primary/90 text-primary-foreground"
                  disabled={savingUid === editingUser.uid}
                  onClick={() => void handleSaveCustomGrant()}
                >
                  {savingUid === editingUser.uid && <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />}
                  Apply Badge &amp; Perks
                </Button>
              </div>
            </div>
          )}

          {/* Super Admin Phone Approval Drawer */}
          {approvingPhoneUser && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-amber-500/20 grid place-items-center text-amber-600 dark:text-amber-400 shrink-0">
                    <Phone className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-foreground">
                      Approve Mobile Number for {approvingPhoneUser.displayName}
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate">
                      {approvingPhoneUser.handle} · Super Admin Review (No Firebase SMS needed)
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setApprovingPhoneUser(null)}
                  className="w-8 h-8 rounded-lg hover:bg-secondary grid place-items-center text-muted-foreground cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Mobile Phone Number (E.164)</label>
                <div className="flex items-center gap-2">
                  <Input
                    value={phoneToApprove}
                    onChange={(e) => setPhoneToApprove(e.target.value)}
                    placeholder="+14155552671"
                    disabled={loadingPhoneDetails || savingUid === approvingPhoneUser.uid}
                    className="h-10 text-sm font-mono"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Review the number submitted by the user or specify an approved phone number. Approving will activate the account and mark phone verification complete immediately without Firebase SMS.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setApprovingPhoneUser(null)}
                >
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
                  disabled={loadingPhoneDetails || savingUid === approvingPhoneUser.uid}
                  onClick={() => void handleConfirmPhoneApproval()}
                >
                  {savingUid === approvingPhoneUser.uid ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  ) : (
                    <Check className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Approve &amp; Verify Number
                </Button>
              </div>
            </div>
          )}

          {/* Account List */}
          <div className="space-y-2">
            {filteredUsers.map((user) => {
              const busy = savingUid === user.uid;
              const isSelf = user.uid === currentUser.uid;
              return (
                <div
                  key={user.uid}
                  className="rounded-2xl bg-secondary/40 border border-border/80 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar className="w-11 h-11 ring-1 ring-border shrink-0">
                      {user.avatarUrl && <AvatarImage src={user.avatarUrl} alt={user.displayName} />}
                      <AvatarFallback className="font-semibold">
                        {user.displayName.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-sm truncate">{user.displayName}</span>
                        <VerifiedBadge tier={user.verifiedBadge} perks={user.badgePerks} size="sm" interactive />
                        {user.phoneVerified && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                            <Check className="w-3 h-3" /> Phone Verified
                          </span>
                        )}
                        {user.phoneVerificationRequested && !user.phoneVerified && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-700 dark:text-amber-300 font-semibold animate-pulse flex items-center gap-1">
                            <Phone className="w-3 h-3" /> Approval Requested
                          </span>
                        )}
                        {isSelf && (
                          <span className="text-[11px] font-medium text-amber-500">· You</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {user.handle}
                        {user.company ? ` · ${user.company}` : user.role ? ` · ${user.role}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void openPhoneApprovalModal(user)}
                      className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        user.phoneVerificationRequested && !user.phoneVerified
                          ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm ring-2 ring-amber-500/40 animate-pulse'
                          : user.phoneVerified
                          ? 'bg-emerald-500/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                          : 'bg-secondary/70 hover:bg-secondary text-foreground'
                      }`}
                      title={user.phoneVerified ? 'Manage Verified Phone' : 'Approve / Add Phone'}
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>
                        {user.phoneVerificationRequested && !user.phoneVerified
                          ? 'Approve Phone'
                          : user.phoneVerified
                          ? 'Phone ✓'
                          : 'Add Phone'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickAssign(user, 'gold')}
                      className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        user.verifiedBadge === 'gold'
                          ? 'bg-amber-500/20 border border-amber-500/50 text-amber-700 dark:text-amber-300'
                          : 'bg-secondary/70 hover:bg-amber-500/15 text-foreground'
                      }`}
                      title="Grant Official Gold Badge"
                    >
                      <VerifiedSealSvg tier="gold" className="w-3.5 h-3.5" />
                      <span>Gold</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickAssign(user, 'silver')}
                      className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        user.verifiedBadge === 'silver'
                          ? 'bg-slate-400/25 border border-slate-400/60 text-foreground'
                          : 'bg-secondary/70 hover:bg-slate-400/20 text-foreground'
                      }`}
                      title="Grant Pro Silver Badge"
                    >
                      <VerifiedSealSvg tier="silver" className="w-3.5 h-3.5" />
                      <span>Silver</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickAssign(user, 'blue')}
                      className={`h-9 px-3 rounded-full text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${
                        user.verifiedBadge === 'blue'
                          ? 'bg-sky-500/20 border border-sky-500/50 text-sky-700 dark:text-sky-300'
                          : 'bg-secondary/70 hover:bg-sky-500/15 text-foreground'
                      }`}
                      title="Grant Trusted Blue Badge"
                    >
                      <VerifiedSealSvg tier="blue" className="w-3.5 h-3.5" />
                      <span>Blue</span>
                    </button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 px-2.5 text-xs"
                      disabled={busy}
                      onClick={() => openGrantEditor(user)}
                    >
                      <Shield className="w-3.5 h-3.5 mr-1" />
                      Perks
                    </Button>
                  </div>
                </div>
              );
            })}

            {filteredUsers.length === 0 && (
              <div className="py-10 text-center text-sm text-muted-foreground">
                No matching accounts found.
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
