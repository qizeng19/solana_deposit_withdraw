import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { BurryEscrow } from "./target/types/burry_escrow";
import { PublicKey } from "@solana/web3.js";

// 简单的使用示例
export async function simpleExample() {
    // 1. 设置 provider 和 program
    const provider = anchor.AnchorProvider.env();
    anchor.setProvider(provider);

    const program = new Program<BurryEscrow>(
        require("./target/idl/burry_escrow.json"),
        provider
    );

    const wallet = provider.wallet;
    const ESCROW_SEED = "MICHAEL BURRY";
    const SOL_USDC_FEED = "HJ5vVsPa7KKKcPMi7DyjqC3CsQmdUMeSneFwf7jrjqNt";

    // 2. 计算 escrow 账户地址
    const escrowAccount = PublicKey.findProgramAddressSync(
        [Buffer.from(ESCROW_SEED), wallet.payer.publicKey.toBuffer()],
        program.programId
    )[0];

    console.log("Escrow Account:", escrowAccount.toString());

    // 3. 存款操作
    async function depositToEscrow() {
        try {
            const tx = await program.methods
                .deposit(
                    new anchor.BN(800), // escrow_amt (lamports)
                    new anchor.BN(200)  // unlock_price
                )
                .accounts({
                    user: wallet.payer.publicKey,
                    escrowAccount: escrowAccount,
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .rpc();

            console.log("Deposit transaction:", tx);
            return tx;
        } catch (error) {
            console.error("Deposit failed:", error);
            throw error;
        }
    }

    // 4. 提取操作
    async function withdrawFromEscrow() {
        try {
            const tx = await program.methods
                .withdraw()
                .accounts({
                    user: wallet.payer.publicKey,
                    escrowAccount: escrowAccount,
                    feedAggregator: new PublicKey(SOL_USDC_FEED),
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .rpc();

            console.log("Withdraw transaction:", tx);
            return tx;
        } catch (error) {
            console.error("Withdraw failed:", error);
            throw error;
        }
    }

    // 5. 查询 escrow 账户数据
    async function getEscrowData() {
        try {
            const accountData = await program.account.escrowState.fetch(escrowAccount);
            console.log("Escrow data:", {
                unlockPrice: accountData.unlockPrice,
                escrowAmount: accountData.escrowAmount.toString(),
            });
            return accountData;
        } catch (error) {
            console.log("Account not found or error:", error);
            return null;
        }
    }

    // 6. 查询账户余额
    async function getAccountBalance(publicKey: PublicKey) {
        const balance = await provider.connection.getBalance(publicKey, "confirmed");
        console.log("Balance:", balance / anchor.web3.LAMPORTS_PER_SOL, "SOL");
        return balance;
    }

    // 使用示例
    try {
        // 检查用户余额
        await getAccountBalance(wallet.payer.publicKey);

        // 检查 escrow 账户是否存在
        const accountInfo = await provider.connection.getAccountInfo(escrowAccount);
        if (accountInfo) {
            console.log("Escrow account exists");
            await getEscrowData();
        } else {
            console.log("Escrow account does not exist, creating...");
            await depositToEscrow();
        }

        // 等待一段时间后尝试提取
        // await withdrawFromEscrow();

    } catch (error) {
        console.error("Operation failed:", error);
    }
}

// React 组件示例
export function EscrowComponent() {
    const [loading, setLoading] = React.useState(false);
    const [escrowData, setEscrowData] = React.useState(null);
    const [error, setError] = React.useState(null);

    const handleDeposit = async () => {
        setLoading(true);
        setError(null);

        try {
            const provider = anchor.AnchorProvider.env();
            const program = new Program<BurryEscrow>(
                require("./target/idl/burry_escrow.json"),
                provider
            );

            const wallet = provider.wallet;
            const escrowAccount = PublicKey.findProgramAddressSync(
                [Buffer.from("MICHAEL BURRY"), wallet.payer.publicKey.toBuffer()],
                program.programId
            )[0];

            const tx = await program.methods
                .deposit(new anchor.BN(1000000000), new anchor.BN(200)) // 1 SOL, unlock at $200
                .accounts({
                    user: wallet.payer.publicKey,
                    escrowAccount: escrowAccount,
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .rpc();

            console.log("Deposit successful:", tx);
            // 刷新数据
            const data = await program.account.escrowState.fetch(escrowAccount);
            setEscrowData(data);

        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const handleWithdraw = async () => {
        setLoading(true);
        setError(null);

        try {
            const provider = anchor.AnchorProvider.env();
            const program = new Program<BurryEscrow>(
                require("./target/idl/burry_escrow.json"),
                provider
            );

            const wallet = provider.wallet;
            const escrowAccount = PublicKey.findProgramAddressSync(
                [Buffer.from("MICHAEL BURRY"), wallet.payer.publicKey.toBuffer()],
                program.programId
            )[0];

            const tx = await program.methods
                .withdraw()
                .accounts({
                    user: wallet.payer.publicKey,
                    escrowAccount: escrowAccount,
                    feedAggregator: new PublicKey("HJ5vVsPa7KKKcPMi7DyjqC3CsQmdUMeSneFwf7jrjqNt"),
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .rpc();

            console.log("Withdraw successful:", tx);
            setEscrowData(null); // 账户被关闭，数据清空

        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div>
        <h2>Burry Escrow </h2>

    {
        escrowData && (
            <div>
            <p>解锁价格: ${ escrowData.unlockPrice } </p>
                < p > 托管金额: { escrowData.escrowAmount / anchor.web3.LAMPORTS_PER_SOL } SOL </p>
                    </div>
      )
    }

    <button onClick={ handleDeposit } disabled = { loading } >
        { loading? "处理中...": "存款" }
        </button>

        < button onClick = { handleWithdraw } disabled = { loading || !escrowData
}>
    { loading? "处理中...": "提取" }
    </button>

{ error && <p style={ { color: 'red' } }> 错误: { error } </p> }
</div>
  );
}
