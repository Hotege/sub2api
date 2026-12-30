
import { createApp } from 'vue';

import router from './router.js';

import Header from './components/header.js';
import Footer from './components/footer.js?v=20261226';
import PageHeader from './components/console/page-header.js';
import ResourcePage from './components/console/resource-page.js';
import DataTable from './components/console/data-table.js';
import CPagination from './components/console/pagination.js';
import FilterBar from './components/console/filter-bar.js';
import FormFields from './components/console/form-fields.js';
import DateRange from './components/console/date-range.js';
import CModal from './components/console/modal.js';
import CTabs from './components/console/tabs.js';
import EmptyState from './components/console/empty-state.js';
import CopyButton from './components/console/copy-button.js';
import StatusBadge from './components/console/status-badge.js';
import ProgressBar from './components/console/progress-bar.js';
import DetailPanel from './components/console/detail-panel.js';
import ConsoleToast, { toast } from './components/console/toast.js';
import ConfirmDialog, { confirmAction } from './components/console/confirm-dialog.js';
import { setStepUpHandler } from './api.js';

const App = {
    components: {
        Header,
        Footer, ConsoleToast, ConfirmDialog
    },

    data: () => ({ homeBrand: null }),
    provide() {
        return { setHomeBrand: brand => { this.homeBrand = brand; } };
    },

    template: `
        <div class="flex min-h-screen flex-col">
            <Header :brand="homeBrand" />
            <main class="flex-1">
                <router-view></router-view>
            </main>
            <Footer :brand="homeBrand" />
            <console-toast/><confirm-dialog/>
        </div>
    `
};

const app = createApp(App);

for (const [name, component] of Object.entries({ PageHeader, ResourcePage, DataTable, CPagination, FilterBar,
    FormFields, DateRange, CModal, CTabs, EmptyState, CopyButton, StatusBadge, ProgressBar, DetailPanel })) {
    app.component(name, component);
}
app.config.globalProperties.$toast = toast;
app.config.globalProperties.$confirm = message => confirmAction(message);
setStepUpHandler(() => confirmAction('此项操作需要验证身份，请输入身份验证器中的动态验证码。', true));
router.onError(() => toast('页面加载失败，请刷新页面重试', 'error'));
app.use(router);

app.mount('#app');
