'use client';

import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FirestoreErrorBoundaryProps {
  children: React.ReactNode;
}

interface FirestoreErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class FirestoreErrorBoundary extends React.Component<
  FirestoreErrorBoundaryProps,
  FirestoreErrorBoundaryState
> {
  constructor(props: FirestoreErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): FirestoreErrorBoundaryState {
    let message = 'Something went wrong while syncing your workspace.';
    if (error?.message) {
      try {
        const parsed = JSON.parse(error.message) as { error?: string };
        if (parsed.error) {
          message = parsed.error.toLowerCase().includes('quota')
            ? 'Database daily quota was reached. Please try again tomorrow.'
            : 'Unable to sync data right now. Please refresh and try again.';
        }
      } catch {
        message = 'An unexpected error occurred. Please reload the page.';
      }
    }
    return { hasError: true, message };
  }

  override componentDidCatch(error: Error) {
    console.error('Application error boundary caught:', error);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F6F4EE] p-6">
          <div className="max-w-md rounded-2xl border border-[#E4DFD4] bg-white p-6 text-center space-y-4 shadow-xs">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-800">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-medium text-[#181C18]">
                Workspace Sync Interrupted
              </h2>
              <p className="text-xs leading-relaxed text-[#5B635C]">
                {this.state.message}
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                if (typeof window !== 'undefined') {
                  window.location.reload();
                }
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reload Studio
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
