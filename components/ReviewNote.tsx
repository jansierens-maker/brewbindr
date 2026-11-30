import React from 'react';
import { useTranslation } from '../App';
import type { LibraryIngredient } from '../types';

/** On the brewery's own item: why its submission to the public library was not published. */
const ReviewNote: React.FC<{ item: Pick<LibraryIngredient, 'review' | 'status'> }> = ({ item }) => {
  const { t } = useTranslation();
  const review = item.review;
  if (!review || item.status === 'approved') return null;
  const head = review.outcome === 'merged'
    ? t('lib_review_note_merged').replace('{name}', review.into ?? '')
    : t('lib_review_note_rejected');
  return (
    <span className="block mt-2 text-[11px] font-normal normal-case tracking-normal leading-snug p-2 rounded-[var(--radius-sm)] bg-[var(--color-bg-subtle)] border border-[var(--color-border)] text-[var(--color-text-muted)]">
      <i className={`fas ${review.outcome === 'merged' ? 'fa-code-merge' : 'fa-circle-info'} mr-1.5`} aria-hidden="true"></i>
      <span className="font-bold text-[var(--color-text)]">{head}</span>
      {review.note && <span>: {review.note}</span>}
    </span>
  );
};

export default ReviewNote;
