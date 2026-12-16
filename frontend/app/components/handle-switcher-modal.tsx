import * as React from 'react';
import { Check } from 'lucide-react';
import type { Handle } from '~/types/handle';
import { Avatar, AvatarFallback, AvatarImage } from '@leteem/ui-kit/ui/avatar';
import { ResponsiveModal } from '@leteem/ui-kit/ui/responsive-modal';
import { useAvatarUpdate } from '~/hooks/avatar-update-context';

interface HandleSwitcherModalProps {
  isOpen: boolean;
  handles: Handle[];
  activeHandleId: string | null;
  onClose: () => void;
  onSwitchHandle: (handleId: string) => Promise<void>;
  isLoading?: boolean;
  onEditHandle?: (handleId: string) => void;
}

export function HandleSwitcherModal({
  isOpen,
  handles,
  activeHandleId,
  onClose,
  onSwitchHandle,
  isLoading,
  onEditHandle,
}: HandleSwitcherModalProps) {
  const [switchingHandleId, setSwitchingHandleId] = React.useState<string | null>(null);
  const { lastAvatarUpdateTimestamp } = useAvatarUpdate();

  const getInitials = (name?: string, handle?: Handle) => {
    if (name) {
      return name
        .split(' ')
        .map(n => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
    }
    if (handle?.profile?.displayName) {
      return handle.profile.displayName
        .split(' ')
        .map(n => n[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);
    }
    return 'H';
  };

  const handleSwitchClick = async (handleId: string) => {
    if (activeHandleId === handleId || isLoading || switchingHandleId) return;

    try {
      setSwitchingHandleId(handleId);
      console.log('[HandleSwitcherModal] Starting switch to handle:', handleId);
      await onSwitchHandle(handleId);
      console.log('[HandleSwitcherModal] Switch completed, closing modal');
      // Small delay to ensure state updates are processed
      await new Promise(resolve => setTimeout(resolve, 100));
      onClose();
    } catch (error) {
      console.error('[HandleSwitcherModal] Failed to switch handle:', error);
    } finally {
      setSwitchingHandleId(null);
    }
  };

  const content = (
    <div className="space-y-3">
      {handles.map(handle => (
        <div key={handle.id} className="flex gap-2">
          <button
            onClick={() => handleSwitchClick(handle.id)}
            disabled={isLoading || switchingHandleId !== null}
            className={`flex-1 flex items-center space-x-4 p-4 rounded-[1.5rem] transition-all border-2 ${
              activeHandleId === handle.id
                ? 'bg-primary/10 border-primary/30'
                : 'bg-background border-primary/10 hover:border-primary/20 hover:bg-primary/5'
            } ${isLoading || switchingHandleId !== null ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <Avatar className="h-14 w-14 ring-2 ring-background shadow-md flex-shrink-0">
              <AvatarFallback className="bg-gradient-to-br from-primary to-blue-600 text-white font-bold">
                {getInitials(handle.profile?.displayName, handle)}
              </AvatarFallback>
              {handle.profile?.avatarUrl && (
                <AvatarImage src={`${handle.profile.avatarUrl}?v=${lastAvatarUpdateTimestamp}`} />
              )}
            </Avatar>

            <div className="flex-1 min-w-0 text-left">
              <div className="font-black text-sm truncate">
                {handle.profile?.displayName || 'Traveler'}
              </div>
              <div className="text-[10px] font-bold text-primary/40 uppercase tracking-widest truncate">
                @{handle.alias || handle.value}
              </div>
            </div>

            {switchingHandleId === handle.id ? (
              <div className="flex-shrink-0">
                <div className="animate-spin rounded-full h-5 w-5 border-2 border-primary border-t-transparent" />
              </div>
            ) : activeHandleId === handle.id ? (
              <div className="flex-shrink-0 text-primary">
                <Check className="h-5 w-5" />
              </div>
            ) : null}
          </button>

          {/* Edit button */}
          <button
            onClick={() => {
              onEditHandle?.(handle.id);
              onClose();
            }}
            disabled={isLoading || switchingHandleId !== null}
            className="flex-shrink-0 px-4 py-4 rounded-[1.5rem] bg-primary/10 hover:bg-primary/20 border-2 border-primary/20 transition-all disabled:opacity-50"
            title="Edit handle profile"
          >
            <span className="text-sm font-bold">Edit</span>
          </button>
        </div>
      ))}
    </div>
  );

  return (
    <ResponsiveModal
      isOpen={isOpen}
      onClose={onClose}
      title="Switch Handle"
      desktopContentClassName="max-w-[450px] rounded-[2rem]"
      mobileBodyClassName="max-h-[80vh] overflow-y-auto"
    >
      <div className="max-h-[60vh] overflow-y-auto">{content}</div>
    </ResponsiveModal>
  );
}
