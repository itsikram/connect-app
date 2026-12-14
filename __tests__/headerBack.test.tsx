import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import {
  NavigationContainer,
  StackRouter,
  TabRouter,
  createNavigationContainerRef,
  createNavigatorFactory,
  useNavigationBuilder,
} from '@react-navigation/native';
import { goBackInTab } from '../src/components/header/goBackInTab';

// The real navigators' logic without their native views.
const Stack = createNavigatorFactory((props: any) => {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, props);
  return (
    <NavigationContent>
      {state.routes.map(route => (
        <React.Fragment key={route.key}>{descriptors[route.key].render()}</React.Fragment>
      ))}
    </NavigationContent>
  );
})() as any;

const Page = () => null;
const ref = createNavigationContainerRef<any>();
let tabNavigation: any;
// Tab headers get the navigation object of their tab's route.
const Tabs = createNavigatorFactory((props: any) => {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(TabRouter, props);
  tabNavigation = descriptors[state.routes[state.index].key].navigation;
  return (
    <NavigationContent>
      {state.routes.map(route => (
        <React.Fragment key={route.key}>{descriptors[route.key].render()}</React.Fragment>
      ))}
    </NavigationContent>
  );
})() as any;
const stackOf = (main: string) => () => (
  <Stack.Navigator>
    <Stack.Screen name={main} component={Page} />
    <Stack.Screen name="SinglePost" component={Page} />
    <Stack.Screen name="ConnectProfile" component={Page} />
  </Stack.Navigator>
);
const HomeStack = stackOf('HomeMain');
const ConnectsStack = stackOf('ConnectsMain');

const path = () => {
  const root = ref.getRootState();
  const tab = root.routes[root.index];
  return [tab.name, ...(tab.state?.routes.map(route => route.name) ?? [])].join('/');
};
const go = (...args: any[]) => act(async () => (ref.navigate as any)(...args));
const back = () => act(async () => goBackInTab(tabNavigation));

it('closes the page on top of the open tab', async () => {
  let tree: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <NavigationContainer ref={ref}>
        <Tabs.Navigator>
          <Tabs.Screen name="Home" component={HomeStack} />
          <Tabs.Screen name="Connects" component={ConnectsStack} />
        </Tabs.Navigator>
      </NavigationContainer>,
    );
  });

  await go('Home', { screen: 'SinglePost' });
  await go('Home', { screen: 'ConnectProfile' });
  expect(path()).toBe('Home/HomeMain/SinglePost/ConnectProfile');
  await back();
  expect(path()).toBe('Home/HomeMain/SinglePost');
  await back();
  expect(path()).toBe('Home/HomeMain');

  // The other tab has its own stack.
  await go('Connects', { screen: 'ConnectProfile' });
  expect(path()).toBe('Connects/ConnectsMain/ConnectProfile');
  await back();
  expect(path()).toBe('Connects/ConnectsMain');

  await act(async () => tree.unmount());
});
