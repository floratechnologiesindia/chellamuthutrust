import mongoose, { Schema } from 'mongoose';
import { v4 as uuidv4 } from 'uuid';

export interface IFoodSlotCartItem {
  home_id: string;
  trust_id: string;
  date: string;
  time_slot: string;
  amount: number;
  food_slot_id?: string | null;
  home_name?: string;
}

export interface IFoodSlotCart {
  _id: string;
  items: IFoodSlotCartItem[];
  total_amount: number;
  donor_id?: string;
  occasion_type?: string;
  occasion_note?: string;
  recurring_frequency?: string;
  donation_for?: string;
  event_date?: string;
  reason?: string;
  sponsor_for?: string;
  donate_on_behalf_of?: string;
  status: 'pending' | 'paid' | 'expired';
  created_at: Date;
  updated_at: Date;
}

const itemSchema = new Schema<IFoodSlotCartItem>(
  {
    home_id: { type: String, required: true },
    trust_id: { type: String, required: true },
    date: { type: String, required: true },
    time_slot: { type: String, required: true },
    amount: { type: Number, required: true },
    food_slot_id: String,
    home_name: String,
  },
  { _id: false },
);

const foodSlotCartSchema = new Schema<IFoodSlotCart>(
  {
    _id: { type: String, default: () => uuidv4() },
    items: { type: [itemSchema], required: true },
    total_amount: { type: Number, required: true },
    donor_id: String,
    occasion_type: String,
    occasion_note: String,
    recurring_frequency: String,
    donation_for: String,
    event_date: String,
    reason: String,
    sponsor_for: String,
    donate_on_behalf_of: String,
    status: { type: String, default: 'pending', enum: ['pending', 'paid', 'expired'] },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } },
);

export const FoodSlotCart = mongoose.model<IFoodSlotCart>('FoodSlotCart', foodSlotCartSchema);
