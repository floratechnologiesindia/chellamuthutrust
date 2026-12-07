import mongoose, { Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

export type ThankYouEntityType =
  | 'food_slot'
  | 'food_cart'
  | 'donation_payment'
  | 'kind_donation'
  | 'corpus_fund';

export interface IThankYouNote {
  _id: string;
  reference_key: string;
  ref_number: string;
  entity_type: ThankYouEntityType;
  entity_id: string;
  donor_id?: string;
  amount: number;
  pdf_url?: string;
  pdf_filename?: string;
  email_sent: boolean;
  whatsapp_sent: boolean;
  sent_at?: Date;
  created_at: Date;
}

const thankYouNoteSchema = new Schema<IThankYouNote>(
  {
    _id: { type: String, default: uuidv4 },
    reference_key: { type: String, required: true, unique: true, index: true },
    ref_number: { type: String, required: true, unique: true },
    entity_type: { type: String, required: true },
    entity_id: { type: String, required: true, index: true },
    donor_id: String,
    amount: { type: Number, required: true },
    pdf_url: String,
    pdf_filename: String,
    email_sent: { type: Boolean, default: false },
    whatsapp_sent: { type: Boolean, default: false },
    sent_at: Date,
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false } },
);

export const ThankYouNote = mongoose.model<IThankYouNote>('ThankYouNote', thankYouNoteSchema);
