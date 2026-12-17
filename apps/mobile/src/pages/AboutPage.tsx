/**
 * 关于页（§10.7）：产品名「热量PK」、版本号（构建时 VITE_APP_VERSION，缺省 1.0.0）、
 * 一句产品说明；不使用参考图/水印/假公司信息。
 */
import { TopBar } from '../components/TopBar';
import { IconHeart, IconLeaf, IconScale } from '../components/Icons';
import logo from '../assets/icon/logo.png';
import { DEFAULT_APP_VERSION } from '../lib/server';
import '../styles/me.css';

export default function AboutPage() {
  const version = import.meta.env.VITE_APP_VERSION ?? DEFAULT_APP_VERSION;

  return (
    <div className="page page--paper" data-testid="about-page">
      <div className="page__content me-content">
        <TopBar title="关于" backTo="/me" />

        <section className="about-hero" aria-label="关于热量PK">
          <img className="about-hero__logo" src={logo} alt="" width={76} height={76} draggable={false} />
          <div className="about-hero__name">热量PK</div>
          <div className="about-hero__tagline">一起记录每日热量，互相鼓励坚持下去</div>
          <div className="about-hero__version tabular" data-testid="about-version">
            版本 {version}
          </div>
        </section>

        <div className="about-cards">
          <section className="about-card">
            <h2 className="about-card__title">
              <IconHeart size={16} />
              一起吃出更好的自己
            </h2>
            <p className="about-card__text">
              记录每天吃了什么，热量一目了然；和饭搭子比一比每日总量，互相鼓励、好好吃饭。
            </p>
          </section>

          <section className="about-card">
            <h2 className="about-card__title">
              <IconScale size={16} />
              不追求极端节食
            </h2>
            <p className="about-card__text">
              体重目标只是按 BMI 22 粗略估算的参考值，帮助你观察趋势；所有数字都不构成医疗建议。
            </p>
          </section>

          <section className="about-card">
            <h2 className="about-card__title">
              <IconLeaf size={16} />
              数据由你掌控
            </h2>
            <p className="about-card__text">
              这是可自建服务器的应用：账号、食物记录与照片都保存在部署者配置的服务器与你自己的手机上；
              原图只留在本机，AI 识别由部署者配置的服务商完成。详见「隐私说明」。
            </p>
          </section>
        </div>

        <div className="about-foot">热量PK · v{version} · 自托管 · 无广告 · 无第三方统计</div>
      </div>
    </div>
  );
}
