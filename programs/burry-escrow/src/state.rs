use anchor_lang::prelude::*;

pub const ESCROW_SEED: &[u8] = b"MICHAEL BURRY";
pub const SOL_USDC_FEED: &str = "HJ5vVsPa7KKKcPMi7DyjqC3CsQmdUMeSneFwf7jrjqNt";

#[account]
#[derive(InitSpace)]
pub struct EscrowState {
    pub unlock_price: f64,
    pub escrow_amount: u64,
}