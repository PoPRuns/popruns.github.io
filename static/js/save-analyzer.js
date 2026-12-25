/**
 * Page logic shared by the save analyzers that list unlockable items by tab and section.
 * Each page supplies its data.js and decides, from a loaded save, which items are unlocked.
 */

import { createStickyTabs } from './sticky-tabs.js';

export function createAnalyzer(initialData, { tabWrapperClass, createItemIcon } = {}) {
    let renderData = structuredClone(initialData);
    const stickyTabs = createStickyTabs(document.getElementById('tab-buttons-container'));

    function renderTabButtons(tab) {
        const mainDiv = document.getElementById('tab-buttons-container');
        mainDiv.innerText = '';
        renderData.forEach(obj => {
            const tabButton = document.createElement('button');
            tabButton.classList.add("tab-button");
            if (obj.tab === tab) {
                tabButton.classList.add("tab-button-selected");
            }
            tabButton.onclick = () => {
                render(obj.tab);
                stickyTabs.scrollToStart();
            };
            tabButton.innerText = obj.tab;
            if (tabWrapperClass) {
                const wrapper = document.createElement('div');
                wrapper.classList.add(tabWrapperClass);
                wrapper.appendChild(tabButton);
                mainDiv.appendChild(wrapper);
            } else {
                mainDiv.appendChild(tabButton);
            }
        });
    }

    function createItem(value) {
        const listItemDiv = document.createElement('div');
        listItemDiv.classList.add("section-list-item");
        const mark = document.createElement('div');
        mark.classList.add("item-mark");
        mark.innerText = value.isUnlocked ? "☑️" : "❌";
        listItemDiv.appendChild(mark);

        const listItem = document.createElement('div');
        listItem.classList.add("item-name");
        listItem.innerText = value.displayName;
        listItemDiv.appendChild(listItem);

        const icon = createItemIcon?.(value);
        if (icon) {
            listItem.appendChild(icon);
        }
        if (value.level > 0) {
            const upgradesLeft = value.maxLevel - value.level;
            value.description = `${value.level === 1 ? "" : `+${value.level - 1}`} Unlocked${upgradesLeft ? `, ${upgradesLeft} Upgrade(s) Left` : ""}`;
        }
        if (value.description) {
            const itemDesc = document.createElement('div');
            itemDesc.classList.add('item-description');
            itemDesc.innerText = value.description;
            listItemDiv.appendChild(itemDesc);
        }
        return listItemDiv;
    }

    function render(tab) {
        renderTabButtons(tab);
        const mainDiv = document.getElementById('dynamic');
        mainDiv.innerText = '';
        renderData.find(obj => obj.tab === tab).data.forEach(section => {
            const sectionTitleDiv = document.createElement('div');
            sectionTitleDiv.classList.add("section-header");
            const sectionTitleSpan = document.createElement('span');
            sectionTitleSpan.innerText = section.title;
            sectionTitleDiv.appendChild(sectionTitleSpan);
            if (section.percentage > 0) {
                const percentageDiv = document.createElement('div');
                percentageDiv.classList.add("percent-box");
                const roundedCompletion = Math.round(section.completedPercent * 100) / 100;
                percentageDiv.innerText = `${roundedCompletion} / ${section.percentage} %`;
                sectionTitleDiv.appendChild(percentageDiv);
            }
            mainDiv.appendChild(sectionTitleDiv);
            const sectionDescriptionDiv = document.createElement('div');
            sectionDescriptionDiv.classList.add('section-description');
            sectionDescriptionDiv.innerText = section.description;
            mainDiv.appendChild(sectionDescriptionDiv);
            const sectionData = document.createElement('div');
            sectionData.classList.add('section-data');
            for (const key in section.data) {
                sectionData.appendChild(createItem(section.data[key]));
            }
            // Sections with descriptions become a two column table
            if (sectionData.querySelector('.item-description')) {
                sectionData.classList.add('section-data-described');
            }
            mainDiv.appendChild(sectionData);
        });
    }

    // Start again from the untouched data before applying a newly loaded save
    function reset() {
        renderData = structuredClone(initialData);
    }

    function updateSection(tab, sectionTitle, percentPerItem, checkUnlock) {
        const section = renderData.find(obj => obj.tab === tab).data.find(section => section.title === sectionTitle);
        const sectionData = section.data;
        for (const item in sectionData) {
            const itemProps = sectionData[item];
            const isUnlocked = checkUnlock(item, itemProps);
            itemProps.isUnlocked = isUnlocked;
            section.completedPercent += isUnlocked * (itemProps.level ?? 1) * (itemProps.quantity ?? 1) * percentPerItem;
        }
    }

    return { render, reset, updateSection };
}

// The two handlers below are referenced by inline attributes in the pages
window.openFolderDialog = function openFolderDialog() {
    document.getElementById('folderInput').click();
};

window.handleCopyLocation = function handleCopyLocation(e) {
    navigator.clipboard.writeText(e.target.value);
    document.getElementById("save-location-tooltip-click").style.visibility = "visible";
    setTimeout(() => {
        document.getElementById("save-location-tooltip-click").style.visibility = "hidden";
    }, 3000);
};
