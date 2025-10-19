use anchor_lang::prelude::*;
use switchboard_on_demand::on_demand::accounts::pull_feed::PullFeedAccountData;
use crate::errors::*;
use crate::state::*;
//use std::str::FromStr;

#[derive(Accounts)]
pub struct Withdraw<'info> {
    
    #[account(mut)]
    pub user: Signer<'info>,

    #[account(
        mut,
        seeds = [ESCROW_SEED, user.key().as_ref()],
        bump,
        close = user
    )]
    pub escrow_account: Account<'info, EscrowState>,

    
    /// CHECK: 这个校验写到代码的逻辑里面去判断
    pub feed_aggregator: AccountInfo<'info>,
 


    pub system_program: Program<'info, System>,
}

pub fn withdraw_handler(ctx: Context<Withdraw>) -> Result<()> {
    msg!("withdraw handler from: {:?}", ctx.program_id);
     
    let escrow_state = &ctx.accounts.escrow_account;
    // 知识点 通过这个方式来校验feed的数据是否正常
    //  if ctx.accounts.feed_aggregator.key != &Pubkey::from_str(SOL_USDC_FEED).unwrap() {
    //     return Err(EscrowErrorCode::InvalidSwitchboardFeed.into());
    //     }
    let feed_account = ctx.accounts.feed_aggregator.data.borrow();
    // get result
    let feed = PullFeedAccountData::parse(feed_account).unwrap();

    // 这个使用方式会报错
    // let max_stale_slots = 1_000_000; // Increase this for testing
    // let min_samples = 1;
    
    // // Add better error handling
    // let price = feed
    //     .get_value(&Clock::get()?, max_stale_slots, min_samples, true)
    //     .map_err(|_| {
    //         msg!("Failed to get feed price - feed might be stale");
    //         EscrowErrorCode::InvalidSwitchboardFeed
    //     })?;
    // msg!("Oracle Price: {}", price);

   
  
    let name_bytes = &feed.name;
    let name = std::str::from_utf8(name_bytes)
        .unwrap_or("Invalid UTF-8")
        .trim_matches(char::from(0));
    msg!("Feed name: {}", name);
    let val = feed.result.value;
    if val < escrow_state.unlock_price as i128 {
        return Err(EscrowErrorCode::SolPriceAboveUnlockPrice.into());
    }
    // 'Transfer: `from` must not carry data'
    // 知识点 因为我们正在从一个还保存有数据的账户转移，所以我们不能像之前那样使用 system_program::transfer 方法
    // checked_sub 和 checked_add 成对出现; 减少和增加的金额相等
    **escrow_state.to_account_info().try_borrow_mut_lamports()? = escrow_state
        .to_account_info()
        .lamports()
        .checked_sub(escrow_state.escrow_amount) // 知识点 这个是减去账户的金额
        .ok_or(ProgramError::InvalidArgument)?;

    **ctx.accounts.user.to_account_info().try_borrow_mut_lamports()? = ctx.accounts.user
        .to_account_info()
        .lamports()
        .checked_add(escrow_state.escrow_amount)// 知识点 这个是加上账户的金额
        .ok_or(ProgramError::InvalidArgument)?;
    
    Ok(())
}
