
use anchor_lang::prelude::*;
use crate::state::*;
use anchor_lang::solana_program::{
    system_instruction::transfer,
    program::invoke
};

#[derive(Accounts)]
pub struct Deposit<'info> {
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        init,
        payer = user,
        space = 8 + EscrowState::INIT_SPACE,
        seeds = [ESCROW_SEED, user.key().as_ref()],
        bump
    )]
    pub escrow_account: Account<'info, EscrowState>,

    pub system_program: Program<'info, System>,
}

pub fn deposit_handler(ctx: Context<Deposit>, escrow_amount: u64, unlock_price: u64) -> Result<()> {
    msg!("deposit handler from: {:?}", ctx.program_id);
    let escrow_account = &mut ctx.accounts.escrow_account;
    escrow_account.escrow_amount = escrow_amount;
    escrow_account.unlock_price = unlock_price as f64;

    let transfer_sol_ix = transfer(
        &ctx.accounts.user.key(),
        &escrow_account.key(),
        escrow_amount
    );

    invoke(&transfer_sol_ix, &[
        ctx.accounts.user.to_account_info(),
        escrow_account.to_account_info(),
        ctx.accounts.system_program.to_account_info(),
    ])?;

    msg!("Transfer complete. Escrow will unlock SOL at {}", &ctx.accounts.escrow_account.unlock_price);

    Ok(())
} 