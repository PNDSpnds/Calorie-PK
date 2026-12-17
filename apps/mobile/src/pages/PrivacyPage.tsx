/**
 * 隐私说明页（§10.7 / §12.7）：诚实说明收集哪些数据、用途、原图仅本机、
 * AI 会接收压缩照片/文字、伴侣可见范围、数据保存与删除渠道；
 * 不造假承诺、不要求外链。
 */
import { TopBar } from '../components/TopBar';
import '../styles/me.css';

export default function PrivacyPage() {
  return (
    <div className="page page--paper" data-testid="privacy-page">
      <div className="page__content me-content me-prose">
        <TopBar title="隐私说明" backTo="/me" />

        <p className="me-prose__lead">
          热量PK 是一个可自建服务器的应用：数据保存在部署者配置的服务器和你自己的手机上。
          下面如实说明我们收集什么、怎么用、谁能看到，以及如何删除。
        </p>

        <section className="me-prose__section">
          <h2 className="me-prose__h">我们收集哪些数据</h2>
          <ul className="me-prose__list">
            <li>账号：用户名与密码。密码只保存安全哈希值，不保存明文。</li>
            <li>身体数据：身高（厘米）、你记录的体重（kg，含日期）。</li>
            <li>食物记录：日期、名称、热量（大卡）、来源（营养表 / AI 估算 / 手动修正）、依据说明与文字原文。</li>
            <li>食物照片：手机拍摄的原图；以及服务器保存的压缩图（display）与缩略图（thumb）。</li>
            <li>配对关系与 6 位连接码：只用于你和饭搭子互相查看每日热量对比。</li>
            <li>登录会话凭证；服务器访问日志（IP、时间、接口、状态码），仅用于限流、安全与排障。</li>
          </ul>
          <p className="me-prose__p">
            <strong>不收集</strong>手机号、邮箱、性别、年龄、生日、位置、通讯录、设备标识或广告 ID；
            不接第三方统计或广告 SDK；不做用户画像。
          </p>
        </section>

        <section className="me-prose__section">
          <h2 className="me-prose__h">照片是怎么处理的</h2>
          <p className="me-prose__p">
            <strong>原始照片只保存在你的手机上</strong>，不会上传到服务器，也不会进入服务器备份。
            使用「拍照添加」识别时，应用会先把照片压缩，再把压缩后的工作图发送给服务器上的 AI 识别服务；
            识别成功并保存为食物记录后，服务器只保留压缩图（display）与缩略图（thumb），用于在你的记录和伴侣的对比中展示。
          </p>
          <p className="me-prose__p">
            照片和文字会发送给<strong>当前服务器部署者所配置的 AI 服务商</strong>，仅用于识别食物名称与热量估算；
            不会随照片发送用户名、体重、身高、目标、配对关系或登录凭证。AI 服务商的数据保留与是否用于训练，
            由部署者选择的服务商配置决定，建议部署者选用不用于训练的接口。
          </p>
          <p className="me-prose__p">
            上传失败或识别失败时，原始照片仅保留在本机「待同步」区域，不会写入服务器；你可以在主页重试或丢弃。
          </p>
        </section>

        <section className="me-prose__section">
          <h2 className="me-prose__h">谁可以看到什么</h2>
          <ul className="me-prose__list">
            <li>你自己：全部记录与照片。</li>
            <li>已配对的饭搭子：昵称、头像，每日热量总量与是否记录，你当天食物记录的名称、热量、缩略图与时间。</li>
            <li>
              <strong>饭搭子看不到</strong>：你的用户名、身高、体重、目标体重、AI 依据说明、文字原文、原图或大图；
              解绑后旧照片链接立即失效。
            </li>
            <li>房间信息与热量对比中不包含体重或目标数据；体重页也不包含热量与 PK 信息。</li>
          </ul>
          <p className="me-prose__p">数据不会用于广告或出售给第三方；除上述 AI 识别所必需的内容外，不会提供给其他人。</p>
        </section>

        <section className="me-prose__section">
          <h2 className="me-prose__h">数据保存与删除</h2>
          <ul className="me-prose__list">
            <li>
              服务器上的数据由服务器部署者负责备份与保存。V1 版本不提供账号自助注销；如需删除账号或数据，
              请联系部署者（管理员联系方式可在服务器连接信息中查看，若部署者已配置）。
            </li>
            <li>
              删除单条食物记录后，服务器会同时删除该记录对应的压缩图与缩略图；本机原图会在你删除该记录或清理本机缓存时移除。
            </li>
            <li>
              退出登录或切换服务器会清除本机的登录状态与媒体缓存，并清理本账号的待同步任务；
              <strong>本机原始照片仍保留在手机上</strong>（按服务器与账号隔离），再次登录同一账号且连回同一服务器时仍可见。
            </li>
            <li>卸载应用或清除应用数据会删除本机保存的原图与待同步内容；服务器上的记录不受影响。</li>
          </ul>
        </section>

        <section className="me-prose__section">
          <h2 className="me-prose__h">健康与医疗边界</h2>
          <p className="me-prose__p">
            目标体重按 BMI 22 粗略估算，热量数据用于帮助你记录与观察日常饮食；所有数字仅供参考，
            <strong>不构成医疗诊断或治疗建议</strong>。请不要以极端节食为目标；如有健康问题请咨询专业人士。
          </p>
        </section>

        <p className="me-prose__foot">
          本说明适用于当前连接的服务器；不同部署者的服务器与 AI 服务商配置可能不同，具体以部署者说明为准。
        </p>
      </div>
    </div>
  );
}
