import * as anchor from "@coral-xyz/anchor";
import { Program } from "@coral-xyz/anchor";
import { BurryEscrow } from "../target/types/burry_escrow";
import {
    PublicKey,
    Connection,
    Keypair,
    Transaction,
    TransactionSignature,
    ConfirmOptions,
    SendTransactionError
} from "@solana/web3.js";

// 程序配置
const PROGRAM_ID = new PublicKey("DSWaTAe5TVEogCLQj4xW6ByVHCcnmm4LGbXvkXagJ8uk");
const ESCROW_SEED = "MICHAEL BURRY";
const SOL_USDC_FEED = "HJ5vVsPa7KKKcPMi7DyjqC3CsQmdUMeSneFwf7jrjqNt";

// 初始化程序实例
export class BurryEscrowClient {
    private program: Program<BurryEscrow>;
    private provider: anchor.AnchorProvider;

    constructor(connection: Connection, wallet: anchor.Wallet) {
        this.provider = new anchor.AnchorProvider(connection, wallet, {
            preflightCommitment: "confirmed",
        });
        this.program = new Program<BurryEscrow>(
            require("./target/idl/burry_escrow.json"),
            PROGRAM_ID,
            this.provider
        );
    }

    // 获取用户的 escrow 账户地址
    getEscrowAccountAddress(userPublicKey: PublicKey): PublicKey {
        const [escrowAccount] = PublicKey.findProgramAddressSync(
            [Buffer.from(ESCROW_SEED), userPublicKey.toBuffer()],
            this.program.programId
        );
        return escrowAccount;
    }

    // 检查 escrow 账户是否存在
    async checkEscrowAccountExists(userPublicKey: PublicKey): Promise<boolean> {
        const escrowAccount = this.getEscrowAccountAddress(userPublicKey);
        const accountInfo = await this.provider.connection.getAccountInfo(escrowAccount);
        return accountInfo !== null;
    }

    // 获取 escrow 账户数据
    async getEscrowAccountData(userPublicKey: PublicKey) {
        const escrowAccount = this.getEscrowAccountAddress(userPublicKey);
        try {
            const accountData = await this.program.account.escrowState.fetch(escrowAccount);
            return {
                unlockPrice: accountData.unlockPrice,
                escrowAmount: accountData.escrowAmount,
                accountAddress: escrowAccount,
            };
        } catch (error) {
            console.error("Failed to fetch escrow account data:", error);
            return null;
        }
    }

    // 获取账户余额
    async getAccountBalance(publicKey: PublicKey): Promise<number> {
        const balance = await this.provider.connection.getBalance(publicKey, "confirmed");
        return balance / anchor.web3.LAMPORTS_PER_SOL;
    }

    // 存款到 escrow - 完整流程版本
    async deposit(
        userPublicKey: PublicKey,
        escrowAmount: number, // SOL 数量
        unlockPrice: number,  // 解锁价格
        options?: {
            skipPreflight?: boolean;
            commitment?: ConfirmOptions['commitment'];
            onProgress?: (status: string) => void;
        }
    ): Promise<{
        signature: string;
        confirmed: boolean;
        error?: any;
    }> {
        try {
            const escrowAccount = this.getEscrowAccountAddress(userPublicKey);

            // 转换 SOL 到 lamports
            const escrowAmountLamports = new anchor.BN(escrowAmount * anchor.web3.LAMPORTS_PER_SOL);
            const unlockPriceBN = new anchor.BN(unlockPrice);

            console.log("Depositing:", {
                user: userPublicKey.toString(),
                escrowAccount: escrowAccount.toString(),
                escrowAmount: escrowAmountLamports.toString(),
                unlockPrice: unlockPriceBN.toString(),
            });

            options?.onProgress?.("构建交易中...");

            // 1. 构建交易
            const transaction = await this.program.methods
                .deposit(escrowAmountLamports, unlockPriceBN)
                .accounts({
                    user: userPublicKey,
                    escrowAccount: escrowAccount,
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .transaction();

            // 2. 设置交易选项
            const confirmOptions: ConfirmOptions = {
                commitment: options?.commitment || "confirmed",
                skipPreflight: options?.skipPreflight || false,
                maxRetries: 3,
            };

            options?.onProgress?.("发送交易中...");

            // 3. 发送并确认交易
            const signature = await this.provider.sendAndConfirm(
                transaction,
                [this.provider.wallet.payer], // 签名者
                confirmOptions
            );

            console.log("Deposit transaction signature:", signature);

            // 4. 验证交易状态
            const confirmed = await this.verifyTransaction(signature);

            if (confirmed) {
                options?.onProgress?.("交易确认成功！");
                return { signature, confirmed: true };
            } else {
                throw new Error("交易确认失败");
            }

        } catch (error) {
            console.error("Deposit failed:", error);
            return {
                signature: "",
                confirmed: false,
                error: this.parseError(error)
            };
        }
    }

    // 存款到 escrow - 简化版本（使用 .rpc()）
    async depositSimple(
        userPublicKey: PublicKey,
        escrowAmount: number,
        unlockPrice: number
    ): Promise<string> {
        try {
            const escrowAccount = this.getEscrowAccountAddress(userPublicKey);
            const escrowAmountLamports = new anchor.BN(escrowAmount * anchor.web3.LAMPORTS_PER_SOL);
            const unlockPriceBN = new anchor.BN(unlockPrice);

            const tx = await this.program.methods
                .deposit(escrowAmountLamports, unlockPriceBN)
                .accounts({
                    user: userPublicKey,
                    escrowAccount: escrowAccount,
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .rpc();

            console.log("Deposit transaction signature:", tx);
            return tx;
        } catch (error) {
            console.error("Deposit failed:", error);
            throw error;
        }
    }

    // 从 escrow 提取 - 完整流程版本
    async withdraw(
        userPublicKey: PublicKey,
        options?: {
            skipPreflight?: boolean;
            commitment?: ConfirmOptions['commitment'];
            onProgress?: (status: string) => void;
        }
    ): Promise<{
        signature: string;
        confirmed: boolean;
        error?: any;
    }> {
        try {
            const escrowAccount = this.getEscrowAccountAddress(userPublicKey);

            console.log("Withdrawing:", {
                user: userPublicKey.toString(),
                escrowAccount: escrowAccount.toString(),
                feedAggregator: SOL_USDC_FEED,
            });

            options?.onProgress?.("构建提取交易中...");

            // 1. 构建交易
            const transaction = await this.program.methods
                .withdraw()
                .accounts({
                    user: userPublicKey,
                    escrowAccount: escrowAccount,
                    feedAggregator: new PublicKey(SOL_USDC_FEED),
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .transaction();

            // 2. 设置交易选项
            const confirmOptions: ConfirmOptions = {
                commitment: options?.commitment || "confirmed",
                skipPreflight: options?.skipPreflight || false,
                maxRetries: 3,
            };

            options?.onProgress?.("发送提取交易中...");

            // 3. 发送并确认交易
            const signature = await this.provider.sendAndConfirm(
                transaction,
                [this.provider.wallet.payer],
                confirmOptions
            );

            console.log("Withdraw transaction signature:", signature);

            // 4. 验证交易状态
            const confirmed = await this.verifyTransaction(signature);

            if (confirmed) {
                options?.onProgress?.("提取成功！");
                return { signature, confirmed: true };
            } else {
                throw new Error("交易确认失败");
            }

        } catch (error) {
            console.error("Withdraw failed:", error);
            return {
                signature: "",
                confirmed: false,
                error: this.parseError(error)
            };
        }
    }

    // 从 escrow 提取 - 简化版本
    async withdrawSimple(userPublicKey: PublicKey): Promise<string> {
        try {
            const escrowAccount = this.getEscrowAccountAddress(userPublicKey);

            const tx = await this.program.methods
                .withdraw()
                .accounts({
                    user: userPublicKey,
                    escrowAccount: escrowAccount,
                    feedAggregator: new PublicKey(SOL_USDC_FEED),
                    systemProgram: anchor.web3.SystemProgram.programId,
                })
                .rpc();

            console.log("Withdraw transaction signature:", tx);
            return tx;
        } catch (error) {
            console.error("Withdraw failed:", error);
            throw error;
        }
    }

    // 验证交易状态
    async verifyTransaction(signature: string): Promise<boolean> {
        try {
            const status = await this.provider.connection.getSignatureStatus(signature, {
                searchTransactionHistory: true,
            });

            if (status.value?.err) {
                console.error("Transaction failed:", status.value.err);
                return false;
            }

            return status.value?.confirmationStatus === "confirmed" ||
                status.value?.confirmationStatus === "finalized";
        } catch (error) {
            console.error("Failed to verify transaction:", error);
            return false;
        }
    }

    // 获取交易详情
    async getTransactionDetails(signature: string) {
        try {
            const transaction = await this.provider.connection.getTransaction(signature, {
                commitment: "confirmed",
                maxSupportedTransactionVersion: 0,
            });

            return {
                signature,
                slot: transaction?.slot,
                blockTime: transaction?.blockTime,
                fee: transaction?.meta?.fee,
                success: !transaction?.meta?.err,
                error: transaction?.meta?.err,
                logs: transaction?.meta?.logMessages,
            };
        } catch (error) {
            console.error("Failed to get transaction details:", error);
            return null;
        }
    }

    // 解析错误信息
    private parseError(error: any): any {
        if (error instanceof SendTransactionError) {
            return {
                type: "SendTransactionError",
                message: error.message,
                logs: error.logs,
                signature: error.signature,
            };
        }

        if (error.code) {
            return {
                type: "ProgramError",
                code: error.code,
                message: this.getErrorMessage(error.code),
                originalError: error,
            };
        }

        return {
            type: "UnknownError",
            message: error.message || "Unknown error occurred",
            originalError: error,
        };
    }

    // 获取错误消息
    private getErrorMessage(code: number): string {
        switch (code) {
            case 6000:
                return "无效的 Switchboard 账户";
            case 6001:
                return "价格数据过期，请稍后重试";
            case 6002:
                return "价格数据置信区间超出范围";
            case 6003:
                return "当前 SOL 价格未达到解锁价格，无法提取";
            default:
                return `程序错误代码: ${code}`;
        }
    }
}

// 完整交易流程示例
export async function completeTransactionExample() {
    // 1. 设置连接和钱包
    const connection = new Connection("https://api.devnet.solana.com", "confirmed");
    const wallet = new anchor.Wallet(Keypair.generate()); // 实际使用时应该是用户的钱包

    // 2. 创建客户端实例
    const client = new BurryEscrowClient(connection, wallet);
    const userPublicKey = wallet.publicKey;

    try {
        // 3. 检查用户余额
        const userBalance = await client.getAccountBalance(userPublicKey);
        console.log("User balance:", userBalance, "SOL");

        // 4. 存款示例 - 完整流程
        const escrowAmount = 0.1; // 0.1 SOL
        const unlockPrice = 200;  // 当 SOL 价格达到 200 USDC 时解锁

        console.log("=== 开始存款流程 ===");
        const depositResult = await client.deposit(
            userPublicKey,
            escrowAmount,
            unlockPrice,
            {
                commitment: "confirmed",
                onProgress: (status) => {
                    console.log("进度:", status);
                }
            }
        );

        if (depositResult.confirmed) {
            console.log("✅ 存款成功!");
            console.log("交易签名:", depositResult.signature);

            // 获取交易详情
            const txDetails = await client.getTransactionDetails(depositResult.signature);
            if (txDetails) {
                console.log("交易详情:", {
                    slot: txDetails.slot,
                    fee: txDetails.fee,
                    success: txDetails.success,
                    logs: txDetails.logs?.slice(0, 3) // 只显示前3条日志
                });
            }
        } else {
            console.error("❌ 存款失败:", depositResult.error);
            return;
        }

        // 5. 检查 escrow 账户数据
        console.log("\n=== 检查托管账户状态 ===");
        const escrowData = await client.getEscrowAccountData(userPublicKey);
        if (escrowData) {
            console.log("托管账户数据:", {
                unlockPrice: escrowData.unlockPrice,
                escrowAmount: escrowData.escrowAmount / anchor.web3.LAMPORTS_PER_SOL,
                accountAddress: escrowData.accountAddress.toString(),
            });
        }

        // 6. 提取示例 - 完整流程
        console.log("\n=== 开始提取流程 ===");
        const withdrawResult = await client.withdraw(
            userPublicKey,
            {
                commitment: "confirmed",
                onProgress: (status) => {
                    console.log("进度:", status);
                }
            }
        );

        if (withdrawResult.confirmed) {
            console.log("✅ 提取成功!");
            console.log("交易签名:", withdrawResult.signature);

            // 获取交易详情
            const txDetails = await client.getTransactionDetails(withdrawResult.signature);
            if (txDetails) {
                console.log("交易详情:", {
                    slot: txDetails.slot,
                    fee: txDetails.fee,
                    success: txDetails.success,
                });
            }
        } else {
            console.error("❌ 提取失败:", withdrawResult.error);

            // 如果是价格未达到解锁条件，显示友好提示
            if (withdrawResult.error?.code === 6003) {
                console.log("💡 提示: 当前 SOL 价格未达到解锁价格，请等待价格上升后再试");
            }
        }

    } catch (error) {
        console.error("操作失败:", error);
    }
}

// 简化使用示例
export async function simpleExample() {
    const connection = new Connection("https://api.devnet.solana.com", "confirmed");
    const wallet = new anchor.Wallet(Keypair.generate());
    const client = new BurryEscrowClient(connection, wallet);
    const userPublicKey = wallet.publicKey;

    try {
        // 使用简化版本的方法
        console.log("使用简化版本进行存款...");
        const depositTx = await client.depositSimple(userPublicKey, 0.1, 200);
        console.log("存款交易签名:", depositTx);

        // 等待一段时间后尝试提取
        console.log("等待 5 秒后尝试提取...");
        await new Promise(resolve => setTimeout(resolve, 5000));

        const withdrawTx = await client.withdrawSimple(userPublicKey);
        console.log("提取交易签名:", withdrawTx);

    } catch (error) {
        console.error("操作失败:", error);
    }
}

// React Hook 示例 - 完整交易流程
export function useBurryEscrow(connection: Connection, wallet: anchor.Wallet | null) {
    const [client, setClient] = React.useState<BurryEscrowClient | null>(null);
    const [loading, setLoading] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [transactionStatus, setTransactionStatus] = React.useState<string>("");
    const [lastTransaction, setLastTransaction] = React.useState<{
        signature: string;
        type: 'deposit' | 'withdraw';
        confirmed: boolean;
    } | null>(null);

    React.useEffect(() => {
        if (wallet) {
            setClient(new BurryEscrowClient(connection, wallet));
        }
    }, [connection, wallet]);

    // 存款 - 完整流程
    const deposit = async (
        escrowAmount: number,
        unlockPrice: number,
        options?: {
            onProgress?: (status: string) => void;
        }
    ) => {
        if (!client || !wallet) return;

        setLoading(true);
        setError(null);
        setTransactionStatus("");

        try {
            const result = await client.deposit(
                wallet.publicKey,
                escrowAmount,
                unlockPrice,
                {
                    commitment: "confirmed",
                    onProgress: (status) => {
                        setTransactionStatus(status);
                        options?.onProgress?.(status);
                    }
                }
            );

            if (result.confirmed) {
                setLastTransaction({
                    signature: result.signature,
                    type: 'deposit',
                    confirmed: true
                });
                setTransactionStatus("存款成功！");
                return result;
            } else {
                throw new Error(result.error?.message || "存款失败");
            }
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : "未知错误";
            setError(errorMessage);
            throw err;
        } finally {
            setLoading(false);
        }
    };

    // 提取 - 完整流程
    const withdraw = async (options?: {
        onProgress?: (status: string) => void;
    }) => {
        if (!client || !wallet) return;

        setLoading(true);
        setError(null);
        setTransactionStatus("");

        try {
            const result = await client.withdraw(
                wallet.publicKey,
                {
                    commitment: "confirmed",
                    onProgress: (status) => {
                        setTransactionStatus(status);
                        options?.onProgress?.(status);
                    }
                }
            );

            if (result.confirmed) {
                setLastTransaction({
                    signature: result.signature,
                    type: 'withdraw',
                    confirmed: true
                });
                setTransactionStatus("提取成功！");
                return result;
            } else {
                throw new Error(result.error?.message || "提取失败");
            }
        } catch (err) {
            const errorMessage = err instanceof Error ? err.message : "未知错误";
            setError(errorMessage);
            throw err;
        } finally {
            setLoading(false);
        }
    };

    // 获取托管账户数据
    const getEscrowData = async () => {
        if (!client || !wallet) return null;
        return await client.getEscrowAccountData(wallet.publicKey);
    };

    // 获取交易详情
    const getTransactionDetails = async (signature: string) => {
        if (!client) return null;
        return await client.getTransactionDetails(signature);
    };

    // 检查账户是否存在
    const checkAccountExists = async () => {
        if (!client || !wallet) return false;
        return await client.checkEscrowAccountExists(wallet.publicKey);
    };

    // 获取账户余额
    const getBalance = async () => {
        if (!client || !wallet) return 0;
        return await client.getAccountBalance(wallet.publicKey);
    };

    return {
        client,
        deposit,
        withdraw,
        getEscrowData,
        getTransactionDetails,
        checkAccountExists,
        getBalance,
        loading,
        error,
        transactionStatus,
        lastTransaction,
        clearError: () => setError(null),
        clearStatus: () => setTransactionStatus(""),
    };
}

// 完整的 React 组件示例
export function BurryEscrowComponent() {
    const [connection] = React.useState(() => new Connection("https://api.devnet.solana.com", "confirmed"));
    const [wallet, setWallet] = React.useState<anchor.Wallet | null>(null);
    const [escrowData, setEscrowData] = React.useState<any>(null);
    const [balance, setBalance] = React.useState(0);

    const {
        deposit,
        withdraw,
        getEscrowData,
        getTransactionDetails,
        checkAccountExists,
        getBalance,
        loading,
        error,
        transactionStatus,
        lastTransaction,
        clearError,
        clearStatus
    } = useBurryEscrow(connection, wallet);

    // 初始化钱包
    React.useEffect(() => {
        // 这里应该连接用户的钱包，比如 Phantom、Solflare 等
        // 示例中使用随机生成的钱包
        const newWallet = new anchor.Wallet(anchor.web3.Keypair.generate());
        setWallet(newWallet);
    }, []);

    // 加载数据
    React.useEffect(() => {
        if (wallet) {
            loadData();
        }
    }, [wallet]);

    const loadData = async () => {
        try {
            const [escrow, userBalance] = await Promise.all([
                getEscrowData(),
                getBalance()
            ]);
            setEscrowData(escrow);
            setBalance(userBalance);
        } catch (err) {
            console.error("Failed to load data:", err);
        }
    };

    const handleDeposit = async () => {
        try {
            const escrowAmount = 0.1; // 0.1 SOL
            const unlockPrice = 200;  // $200

            await deposit(escrowAmount, unlockPrice, {
                onProgress: (status) => {
                    console.log("存款进度:", status);
                }
            });

            // 重新加载数据
            await loadData();
        } catch (err) {
            console.error("存款失败:", err);
        }
    };

    const handleWithdraw = async () => {
        try {
            await withdraw({
                onProgress: (status) => {
                    console.log("提取进度:", status);
                }
            });

            // 重新加载数据
            await loadData();
        } catch (err) {
            console.error("提取失败:", err);
        }
    };

    const handleViewTransaction = async () => {
        if (lastTransaction?.signature) {
            const details = await getTransactionDetails(lastTransaction.signature);
            console.log("交易详情:", details);

            // 在浏览器中打开 Solana Explorer
            const explorerUrl = `https://explorer.solana.com/tx/${lastTransaction.signature}?cluster=devnet`;
            window.open(explorerUrl, '_blank');
        }
    };

    if (!wallet) {
        return <div>正在连接钱包...</div>;
    }

    return (
        <div style= {{ padding: '20px', maxWidth: '600px', margin: '0 auto' }
}>
    <h1>Burry Escrow 托管系统 </h1>

{/* 用户信息 */ }
<div style={ { marginBottom: '20px', padding: '15px', border: '1px solid #ccc', borderRadius: '8px' } }>
    <h3>账户信息 </h3>
    < p > <strong>钱包地址: </strong> {wallet.publicKey.toString()}</p >
        <p><strong>余额: </strong> {balance.toFixed(4)} SOL</p >
            </div>

{/* 托管账户状态 */ }
{
    escrowData ? (
        <div style= {{ marginBottom: '20px', padding: '15px', border: '1px solid #4CAF50', borderRadius: '8px', backgroundColor: '#f9f9f9' }
}>
    <h3>托管账户状态 </h3>
    < p > <strong>解锁价格: </strong> ${escrowData.unlockPrice}</p >
        <p><strong>托管金额: </strong> {(escrowData.escrowAmount / anchor.web3.LAMPORTS_PER_SOL).toFixed(4)} SOL </p>
            < p > <strong>账户地址: </strong> {escrowData.accountAddress.toString()}</p >
                </div>
            ) : (
    <div style= {{ marginBottom: '20px', padding: '15px', border: '1px solid #ff9800', borderRadius: '8px', backgroundColor: '#fff3e0' }}>
        <p>暂无托管账户 </p>
        </div>
            )}

{/* 操作按钮 */ }
<div style={ { marginBottom: '20px' } }>
    <button 
                    onClick={ handleDeposit }
disabled = { loading || !!escrowData}
style = {{
    marginRight: '10px',
        padding: '10px 20px',
            backgroundColor: escrowData ? '#ccc' : '#4CAF50',
                color: 'white',
                    border: 'none',
                        borderRadius: '4px',
                            cursor: escrowData ? 'not-allowed' : 'pointer'
}}
                >
    { loading? "处理中...": "存款到托管" }
    </button>

    < button
onClick = { handleWithdraw }
disabled = { loading || !escrowData}
style = {{
    marginRight: '10px',
        padding: '10px 20px',
            backgroundColor: !escrowData ? '#ccc' : '#f44336',
                color: 'white',
                    border: 'none',
                        borderRadius: '4px',
                            cursor: !escrowData ? 'not-allowed' : 'pointer'
}}
                >
    { loading? "处理中...": "从托管提取" }
    </button>

    < button
onClick = { loadData }
style = {{
    padding: '10px 20px',
        backgroundColor: '#2196F3',
            color: 'white',
                border: 'none',
                    borderRadius: '4px',
                        cursor: 'pointer'
}}
                >
    刷新数据
    </button>
    </div>

{/* 交易状态 */ }
{
    transactionStatus && (
        <div style={ { marginBottom: '20px', padding: '15px', border: '1px solid #2196F3', borderRadius: '8px', backgroundColor: '#e3f2fd' } }>
            <h4>交易状态 </h4>
            < p > { transactionStatus } </p>
    {
        lastTransaction && (
            <div>
            <p><strong>交易类型: </strong> {lastTransaction.type === 'deposit' ? '存款' : '提取'}</p >
                <p><strong>交易签名: </strong> {lastTransaction.signature}</p >
                    <button onClick={ handleViewTransaction } style = {{ marginTop: '10px', padding: '5px 10px' }
    }>
        查看交易详情
        </button>
        </div>
                    )
}
</div>
            )}

{/* 错误信息 */ }
{
    error && (
        <div style={ { marginBottom: '20px', padding: '15px', border: '1px solid #f44336', borderRadius: '8px', backgroundColor: '#ffebee' } }>
            <h4>错误信息 </h4>
            < p style = {{ color: '#d32f2f' }
}> { error } </p>
    < button onClick = { clearError } style = {{ marginTop: '10px', padding: '5px 10px' }}>
        清除错误
        </button>
        </div>
            )}

{/* 使用说明 */ }
<div style={ { marginTop: '30px', padding: '15px', border: '1px solid #9E9E9E', borderRadius: '8px', backgroundColor: '#f5f5f5' } }>
    <h4>使用说明 </h4>
    < ul >
    <li>存款: 将 SOL 存入托管账户，设置解锁价格 </li>
        < li > 提取: 当 SOL 价格达到解锁价格时才能提取 </li>
            < li > 当前使用 Devnet 网络进行测试 </li>
                < li > 价格数据来自 Switchboard 预言机 </li>
                    </ul>
                    </div>
                    </div>
    );
}

// 错误处理示例
export function handleEscrowError(error: any): string {
    if (error.code === 6003) {
        return "当前 SOL 价格未达到解锁价格，无法提取";
    } else if (error.code === 6000) {
        return "无效的 Switchboard 账户";
    } else if (error.code === 6001) {
        return "价格数据过期，请稍后重试";
    } else if (error.code === 6002) {
        return "价格数据置信区间超出范围";
    } else {
        return error.message || "未知错误";
    }
}
