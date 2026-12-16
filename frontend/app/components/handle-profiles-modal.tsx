import { X } from 'lucide-react';
import type { Handle } from '~/types/handle';
import { HandlesList } from './handles-list';
import { ProfileEditor } from './profile-editor';
import { ProfileAvatarSection } from './profile-avatar-section';
import { ResponsiveModal } from '@leteem/ui-kit/ui/responsive-modal';
import { useMediaQuery } from '@leteem/ui-kit/hooks/use-media-query';
import { cn } from '@leteem/ui-kit/lib/utils';

interface HandleProfilesModalProps {
  isOpen: boolean;
  handles: Handle[];
  selectedHandleId: string | null;
  isLoading: boolean;
  isSaving: boolean;
  onClose: () => void;
  onSelectHandle: (id: string) => void;
  onCreateHandle: () => void;
  onSaveProfile: (handleId: string, updates: any) => Promise<void>;
  onUpdateHandle: (handleId: string, updates: Partial<Handle>) => Promise<void>;
  onSetPrimaryHandle: (handleId: string) => Promise<void>;
  onDeleteHandle?: (handleId: string) => Promise<void>;
}

/**
 * Renders HandleProfilesModal that automatically adapts to device type:
 * - Desktop/Tablet: 3-column modal (list | avatar | editor) - wide up to 1200px
 * - Mobile: Drawer with stacked layout
 *
 * Backed by the kit's ResponsiveModal (Drawer/Dialog/portal/a11y live in the kit);
 * the wide multi-column layout + custom headers are provided as children.
 */
export function HandleProfilesModal({
  isOpen,
  handles,
  selectedHandleId,
  isLoading,
  isSaving,
  onClose,
  onSelectHandle,
  onCreateHandle,
  onSaveProfile,
  onUpdateHandle,
  onSetPrimaryHandle,
  onDeleteHandle,
}: HandleProfilesModalProps) {
  const { isMobile, isTablet } = useMediaQuery();
  const selectedHandle = handles.find(h => h.id === selectedHandleId);

  const mobileContent = (
    <div className="space-y-4">
      {/* Mobile header (kit's hideHeader skips the default one) */}
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-black italic tracking-tight">Handle &amp; Profiles</h2>
        <button
          onClick={onClose}
          className="p-2 rounded-full bg-primary/5"
          aria-label="Close"
        >
          <X size={18} />
        </button>
      </div>

      {/* Handles List */}
      <div>
        <HandlesList
          handles={handles}
          selectedHandleId={selectedHandleId}
          onSelectHandle={onSelectHandle}
          onCreateHandle={onCreateHandle}
          isLoading={isLoading}
        />
      </div>

      {/* Selected Handle Details */}
      {selectedHandle && (
        <div className="space-y-4 pt-2 border-t border-primary/10">
          {/* Avatar Section */}
          <ProfileAvatarSection
            handle={selectedHandle}
            onUpdateHandle={onUpdateHandle}
            onSetPrimary={onSetPrimaryHandle}
            onDeleteHandle={onDeleteHandle}
            isLoading={isSaving}
          />

          {/* Profile Editor */}
          <ProfileEditor handle={selectedHandle} onSave={onSaveProfile} isSaving={isSaving} />
        </div>
      )}
    </div>
  );

  const desktopContent = (
    <>
      {/* Header */}
      <div className="flex items-center justify-between p-6 border-b border-primary/10">
        <h2 className="text-xl font-black">Handle &amp; Profiles</h2>
        <button
          onClick={onClose}
          className="text-foreground/60 hover:text-foreground transition-colors"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6">
        <div className="grid grid-cols-12 gap-6 h-full">
          {/* Left: Handles List */}
          <div className="col-span-3 border-r border-primary/10 pr-6 overflow-y-auto">
            <HandlesList
              handles={handles}
              selectedHandleId={selectedHandleId}
              onSelectHandle={onSelectHandle}
              onCreateHandle={onCreateHandle}
              isLoading={isLoading}
            />
          </div>

          {/* Middle: Profile Avatar & Settings */}
          {selectedHandle && (
            <div className="col-span-3 border-r border-primary/10 pr-6 overflow-y-auto">
              <ProfileAvatarSection
                handle={selectedHandle}
                onUpdateHandle={onUpdateHandle}
                onSetPrimary={onSetPrimaryHandle}
                onDeleteHandle={onDeleteHandle}
                isLoading={isSaving}
              />
            </div>
          )}

          {/* Right: Profile Editor */}
          <div className="col-span-6 overflow-y-auto">
            <ProfileEditor handle={selectedHandle} onSave={onSaveProfile} isSaving={isSaving} />
          </div>
        </div>
      </div>
    </>
  );

  return (
    <ResponsiveModal
      isOpen={isOpen}
      onClose={onClose}
      title="Handle & Profiles"
      hideHeader
      desktopContentClassName={cn(
        'rounded-[2rem] max-h-[85vh] flex flex-col',
        isTablet ? 'max-w-[90vw]' : 'max-w-[1200px]'
      )}
      desktopBodyClassName="p-0"
      mobileBodyClassName="p-6 max-h-[80vh] overflow-y-auto"
    >
      {isMobile ? mobileContent : desktopContent}
    </ResponsiveModal>
  );
}
