import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { BurryEscrow } from "../target/types/burry_escrow";
import { assert } from "chai";

const ESCROW_SEED = "MICHAEL BURRY";
const SOL_USDC_FEED = "HJ5vVsPa7KKKcPMi7DyjqC3CsQmdUMeSneFwf7jrjqNt";
describe("burry-escrow", () => {
  // Configure the client to use the local cluster.
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.BurryEscrow as Program<BurryEscrow>;

  const wallet = provider.wallet as anchor.Wallet;
   

  const escrowAccount = anchor.web3.PublicKey.findProgramAddressSync(
    [Buffer.from(ESCROW_SEED), wallet.payer.publicKey.toBuffer()],
    program.programId
  )[0];

  console.log("escrowAccount", escrowAccount);

  it("deposit", async () => {
    const accountInfo = await provider.connection.getAccountInfo(escrowAccount);
    console.log("accountInfo", accountInfo);
   
      const tx = await program.methods
        .deposit(new anchor.BN(800), new anchor.BN(200))
        .accounts({
          user:wallet.payer.publicKey,
          escrowAccount,
          systemProgram: anchor.web3.SystemProgram.programId,
        })
        .rpc();
      console.log("deposit transaction signature:", tx);
      await provider.connection.confirmTransaction(tx, "confirmed")
      // Fetch the created account
      const newAccount = await program.account.escrowState.fetch(
        escrowAccount
      )

      const escrowBalance = await provider.connection.getBalance(escrowAccount, "confirmed")
      console.log("On-chain unlock price:", newAccount.unlockPrice)
      console.log("Amount in escrow:", escrowBalance)

      // Check whether the data on-chain is equal to local 'data'
      assert(200 == newAccount.unlockPrice)
      assert(escrowBalance > 0)
  });

  it("withdraw", async () => {
    const tx = await program.methods
      .withdraw()
      .accounts({
        user: wallet.payer.publicKey,
        escrowAccount,
        feedAggregator: new anchor.web3.PublicKey(SOL_USDC_FEED),
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();
      console.log("withdraw transaction signature:", tx);
      await provider.connection.confirmTransaction(tx, "confirmed")
      
    //  // 查询余额
    //  const escrowBalance = await provider.connection.getBalance(escrowAccount, "confirmed")
    //  console.log("Amount in escrow:", escrowBalance)
     // 查询用户余额
     const userBalance = await provider.connection.getBalance(wallet.payer.publicKey, "confirmed")
     console.log("User balance:", userBalance)
  });
});
